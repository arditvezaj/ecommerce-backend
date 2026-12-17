import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type StockMovementType } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import type { AuthenticatedUser } from '../common/types';
import { csvExport, toCsv } from '../common/utils/csv';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { PermissionsService } from '../permissions/permissions.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateWarehouseDto,
  InventoryQueryDto,
  StockAdjustmentDto,
  UpdateWarehouseDto,
} from './dto/inventory.dto';

const ITEM_SORT_FIELDS = {
  productName: (direction: 'asc' | 'desc') => ({
    product: { name: direction },
  }),
  sku: (direction: 'asc' | 'desc') => ({ product: { sku: direction } }),
  currentStock: 'quantity',
  quantity: 'quantity',
  incomingStock: 'incoming',
  outgoingStock: 'reserved',
  updatedAt: 'updatedAt',
  createdAt: 'createdAt',
};

/** Movement types derived from the adjustment reason the dashboard sends. */
const REASON_MOVEMENT_TYPE: Record<string, StockMovementType> = {
  'incoming-shipment': 'RESTOCK',
  return: 'RETURN',
};

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly permissions: PermissionsService,
  ) {}

  async list(query: InventoryQueryDto) {
    const where = await this.itemWhere(query);
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.inventoryItem.findMany({
        where,
        include: this.itemInclude,
        orderBy: resolveOrderBy(query, ITEM_SORT_FIELDS, 'updatedAt'),
        ...toSkipTake(query),
      }),
      this.prisma.inventoryItem.count({ where }),
    ]);
    return collectionResponse(
      data.map((item) => this.presentItem(item)),
      totalItems,
      query,
    );
  }

  async get(id: string) {
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id },
      include: this.itemInclude,
    });
    if (!item) throw new NotFoundException('Inventory item not found.');
    return this.presentItem(item);
  }

  warehouses() {
    return this.prisma.warehouse.findMany({ orderBy: { name: 'asc' } });
  }

  async warehouse(id: string) {
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id },
      include: { _count: { select: { inventoryItems: true } } },
    });
    if (!warehouse) throw new NotFoundException('Warehouse not found.');
    return warehouse;
  }

  async createWarehouse(dto: CreateWarehouseDto, audit: AuditLogInput) {
    const warehouse = await this.prisma.warehouse.create({
      data: {
        name: dto.name.trim(),
        code: dto.code.trim().toUpperCase(),
        address: (dto.address ?? {}) as Prisma.InputJsonValue,
        active: dto.active ?? true,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'inventory',
      targetId: warehouse.id,
      targetLabel: warehouse.code,
      metadata: { entity: 'warehouse' },
    });
    return warehouse;
  }

  async updateWarehouse(
    id: string,
    dto: UpdateWarehouseDto,
    audit: AuditLogInput,
  ) {
    await this.warehouse(id);
    const warehouse = await this.prisma.warehouse.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        code: dto.code?.trim().toUpperCase(),
        address: dto.address as Prisma.InputJsonValue | undefined,
        active: dto.active,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'inventory',
      targetId: warehouse.id,
      targetLabel: warehouse.code,
      metadata: { entity: 'warehouse' },
    });
    return warehouse;
  }

  async deleteWarehouse(id: string, audit: AuditLogInput) {
    const warehouse = await this.warehouse(id);
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
      select: { defaultWarehouseId: true },
    });
    if (settings?.defaultWarehouseId === id) {
      throw new ConflictException(
        'This is the default warehouse. Choose another default in settings first.',
      );
    }
    const [stocked, history] = await Promise.all([
      this.prisma.inventoryItem.count({
        where: { warehouseId: id, quantity: { not: 0 } },
      }),
      this.prisma.stockMovement.count({ where: { warehouseId: id } }),
    ]);
    if (stocked > 0) {
      throw new ConflictException(
        'Warehouse still holds stock. Move or adjust it to zero first.',
      );
    }
    if (history > 0) {
      throw new ConflictException(
        'Warehouse has stock movement history. Deactivate it instead of deleting.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.inventoryItem.deleteMany({ where: { warehouseId: id } });
      await tx.warehouse.delete({ where: { id } });
      await this.audit.write(
        {
          ...audit,
          action: 'delete',
          module: 'inventory',
          targetId: id,
          targetLabel: warehouse.code,
          metadata: { entity: 'warehouse' },
        },
        tx,
      );
    });
    return { success: true, count: 1, affectedIds: [id], skippedIds: [] };
  }

  async movements(query: InventoryQueryDto) {
    const where: Prisma.StockMovementWhereInput = {
      warehouseId: query.warehouseId,
      productId: query.productId,
      variantId: query.variantId,
    };
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.stockMovement.findMany({
        where,
        include: { warehouse: true },
        orderBy: { createdAt: 'desc' },
        ...toSkipTake(query),
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return collectionResponse(
      data.map((movement) => this.presentMovement(movement)),
      totalItems,
      query,
    );
  }

  async adjust(
    dto: StockAdjustmentDto,
    user: AuthenticatedUser,
    audit: AuditLogInput,
  ) {
    if (!dto.productId && !dto.variantId) {
      throw new BadRequestException('productId or variantId is required.');
    }

    const mayOverrideNegative =
      user.roleName === 'Administrator' ||
      this.permissions.hasPermission(user.permissions, 'inventory', 'manage');

    if (dto.allowNegative && !mayOverrideNegative) {
      throw new ForbiddenException(
        'Only administrators can override negative stock protection.',
      );
    }

    const type = REASON_MOVEMENT_TYPE[dto.reason ?? ''] ?? 'ADJUSTMENT';

    const result = await this.prisma.$transaction(async (tx) => {
      const productId = await this.resolveProductId(
        tx,
        dto.productId,
        dto.variantId,
      );
      const existing = await tx.inventoryItem.findFirst({
        where: {
          warehouseId: dto.warehouseId,
          productId: dto.variantId ? null : productId,
          variantId: dto.variantId ?? null,
        },
      });

      const quantityBefore = existing?.quantity ?? 0;
      const quantityAfter = quantityBefore + dto.quantityDelta;

      if (quantityAfter < 0 && !dto.allowNegative) {
        throw new BadRequestException(
          'Stock may not go below zero without admin override.',
        );
      }

      const item = existing
        ? await tx.inventoryItem.update({
            where: { id: existing.id },
            data: { quantity: quantityAfter },
            include: this.itemInclude,
          })
        : await tx.inventoryItem.create({
            data: {
              productId: dto.variantId ? undefined : productId,
              variantId: dto.variantId,
              warehouseId: dto.warehouseId,
              quantity: quantityAfter,
            },
            include: this.itemInclude,
          });

      const movement = await tx.stockMovement.create({
        data: {
          inventoryItemId: item.id,
          productId,
          variantId: dto.variantId,
          warehouseId: dto.warehouseId,
          type,
          quantity: dto.quantityDelta,
          quantityBefore,
          quantityAfter,
          reason: dto.reason,
          note: dto.note,
          actorId: user.id,
        },
      });

      await this.recalculateStock(tx, productId, dto.variantId);
      await this.audit.write(
        {
          ...audit,
          action: 'update',
          module: 'inventory',
          targetId: item.id,
          metadata: {
            movementId: movement.id,
            productId,
            variantId: dto.variantId,
            warehouseId: dto.warehouseId,
            quantityDelta: dto.quantityDelta,
            reason: dto.reason,
          },
        },
        tx,
      );

      return { item, movement };
    });

    // Movement fields at the top level (dashboard's StockMovement); `item`
    // and `movement` kept for existing clients.
    return {
      ...this.presentMovement(result.movement),
      item: this.presentItem(result.item),
      movement: result.movement,
    };
  }

  async export(query: InventoryQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.inventoryItem.findMany({
      where: await this.itemWhere(query),
      include: this.itemInclude,
      take: 5000,
      orderBy: resolveOrderBy(query, ITEM_SORT_FIELDS, 'updatedAt'),
    });
    await this.audit.write({ ...audit, action: 'export', module: 'inventory' });

    return csvExport(
      `inventory-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        rows.map((row) => this.presentItem(row)),
        [
          { key: 'id', header: 'ID' },
          { key: 'productName', header: 'Product' },
          { key: 'sku', header: 'SKU' },
          { key: 'variantName', header: 'Variant' },
          { key: 'warehouseCode', header: 'Warehouse' },
          { key: 'currentStock', header: 'Quantity' },
          { key: 'incomingStock', header: 'Incoming' },
          { key: 'outgoingStock', header: 'Reserved' },
          { key: 'lowStockThreshold', header: 'Low Stock Threshold' },
          { key: 'updatedAt', header: 'Updated At' },
        ],
      ),
    );
  }

  presentItem(item: any) {
    const product = item.product ?? item.variant?.product;
    return {
      ...item,
      productId: item.productId ?? item.variant?.productId ?? null,
      productName: product?.name ?? '',
      productSku: product?.sku,
      sku: item.variant?.sku ?? product?.sku ?? '',
      variantSku: item.variant?.sku,
      variantName: item.variant?.name,
      warehouseName: item.warehouse?.name ?? '',
      warehouseCode: item.warehouse?.code,
      currentStock: item.quantity,
      incomingStock: item.incoming ?? 0,
      outgoingStock: item.reserved ?? 0,
      lowStockThreshold: product?.lowStockThreshold ?? 0,
    };
  }

  presentMovement(movement: any) {
    const type =
      movement.type === 'SALE'
        ? 'outgoing'
        : movement.type === 'RESTOCK' || movement.type === 'RETURN'
          ? 'incoming'
          : 'adjustment';
    return {
      id: movement.id,
      inventoryItemId: movement.inventoryItemId,
      productId: movement.productId,
      variantId: movement.variantId ?? undefined,
      warehouseId: movement.warehouseId,
      warehouseName: movement.warehouse?.name,
      type,
      movementType: String(movement.type).toLowerCase(),
      quantity: movement.quantity,
      quantityBefore: movement.quantityBefore,
      quantityAfter: movement.quantityAfter,
      reason: movement.reason ?? '',
      note: movement.note ?? undefined,
      actorUserId: movement.actorId ?? '',
      happenedAt: movement.createdAt,
      createdAt: movement.createdAt,
    };
  }

  private async itemWhere(
    query: InventoryQueryDto,
  ): Promise<Prisma.InventoryItemWhereInput> {
    const search = containsInsensitive(query.search);
    return {
      warehouseId: query.warehouseId,
      productId: query.productId,
      variantId: query.variantId,
      id: query.lowStockOnly ? { in: await this.lowStockItemIds() } : undefined,
      OR: search
        ? [
            { product: { name: search } },
            { product: { sku: search } },
            { variant: { sku: search } },
            { variant: { name: search } },
            { variant: { product: { name: search } } },
            { warehouse: { name: search } },
            { warehouse: { code: search } },
          ]
        : undefined,
    };
  }

  /**
   * Inventory items at or below their product's low-stock threshold. Prisma
   * cannot compare columns across relations, so this is a single SQL query.
   */
  private async lowStockItemIds() {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT i."id"
      FROM "InventoryItem" i
      LEFT JOIN "ProductVariant" v ON v."id" = i."variantId"
      JOIN "Product" p ON p."id" = COALESCE(i."productId", v."productId")
      WHERE i."quantity" <= p."lowStockThreshold"
    `;
    return rows.map((row) => row.id);
  }

  private async resolveProductId(
    tx: Prisma.TransactionClient,
    productId?: string,
    variantId?: string,
  ) {
    if (productId) return productId;
    if (!variantId)
      throw new BadRequestException('productId or variantId is required.');
    const variant = await tx.productVariant.findUniqueOrThrow({
      where: { id: variantId },
    });
    return variant.productId;
  }

  private async recalculateStock(
    tx: Prisma.TransactionClient,
    productId: string,
    variantId?: string,
  ) {
    if (variantId) {
      const variantStock = await tx.inventoryItem.aggregate({
        where: { variantId },
        _sum: { quantity: true },
      });
      await tx.productVariant.update({
        where: { id: variantId },
        data: { stock: variantStock._sum.quantity ?? 0 },
      });
    }

    const variantCount = await tx.productVariant.count({
      where: { productId },
    });
    const stock =
      variantCount > 0
        ? ((
            await tx.productVariant.aggregate({
              where: { productId },
              _sum: { stock: true },
            })
          )._sum.stock ?? 0)
        : ((
            await tx.inventoryItem.aggregate({
              where: { productId, variantId: null },
              _sum: { quantity: true },
            })
          )._sum.quantity ?? 0);

    await tx.product.update({
      where: { id: productId },
      data: { stock },
    });
    // UNAVAILABLE is set by an admin; a stock change must not undo it.
    await tx.product.updateMany({
      where: { id: productId, availability: { not: 'UNAVAILABLE' } },
      data: { availability: stock <= 0 ? 'OUT_OF_STOCK' : 'AVAILABLE' },
    });
  }

  private readonly itemInclude = {
    product: true,
    variant: { include: { product: true } },
    warehouse: true,
  } satisfies Prisma.InventoryItemInclude;
}
