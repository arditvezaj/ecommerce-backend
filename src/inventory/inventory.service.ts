import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import type { AuthenticatedUser } from '../common/types';
import { csvExport, toCsv } from '../common/utils/csv';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { PermissionsService } from '../permissions/permissions.service';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryQueryDto, StockAdjustmentDto } from './dto/inventory.dto';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly permissions: PermissionsService,
  ) {}

  async list(query: InventoryQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.InventoryItemWhereInput = {
      warehouseId: query.warehouseId,
      productId: query.productId,
      variantId: query.variantId,
      OR: search
        ? [
            { product: { name: search } },
            { product: { sku: search } },
            { variant: { sku: search } },
            { warehouse: { name: search } },
            { warehouse: { code: search } },
          ]
        : undefined,
    };
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.inventoryItem.findMany({
        where,
        include: { product: true, variant: true, warehouse: true },
        orderBy: { [query.sortField || 'updatedAt']: query.sortDirection },
        ...toSkipTake(query),
      }),
      this.prisma.inventoryItem.count({ where }),
    ]);
    return collectionResponse(
      data.map((item) => this.present(item)),
      totalItems,
      query,
    );
  }

  warehouses() {
    return this.prisma.warehouse.findMany({ orderBy: { name: 'asc' } });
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
    return collectionResponse(data, totalItems, query);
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

    const result = await this.prisma.$transaction(async (tx) => {
      const productId = await this.resolveProductId(
        tx,
        dto.productId,
        dto.variantId,
      );
      const existing = await tx.inventoryItem.findFirst({
        where: {
          warehouseId: dto.warehouseId,
          productId: dto.variantId ? undefined : productId,
          variantId: dto.variantId,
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
          })
        : await tx.inventoryItem.create({
            data: {
              productId: dto.variantId ? undefined : productId,
              variantId: dto.variantId,
              warehouseId: dto.warehouseId,
              quantity: quantityAfter,
            },
          });

      const movement = await tx.stockMovement.create({
        data: {
          inventoryItemId: item.id,
          productId,
          variantId: dto.variantId,
          warehouseId: dto.warehouseId,
          type: 'ADJUSTMENT',
          quantity: dto.quantityDelta,
          quantityBefore,
          quantityAfter,
          reason: dto.reason,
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
          },
        },
        tx,
      );

      return { item, movement };
    });

    return result;
  }

  async export(query: InventoryQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.inventoryItem.findMany({
      where: {
        warehouseId: query.warehouseId,
        productId: query.productId,
        variantId: query.variantId,
      },
      include: { product: true, variant: true, warehouse: true },
      take: 5000,
      orderBy: { updatedAt: 'desc' },
    });
    await this.audit.write({ ...audit, action: 'export', module: 'inventory' });

    return csvExport(
      `inventory-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        rows.map((row) => this.present(row)),
        [
          { key: 'id', header: 'ID' },
          { key: 'productName', header: 'Product' },
          { key: 'variantSku', header: 'Variant SKU' },
          { key: 'warehouseCode', header: 'Warehouse' },
          { key: 'quantity', header: 'Quantity' },
          { key: 'reserved', header: 'Reserved' },
        ],
      ),
    );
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
      data: {
        stock,
        availability: stock <= 0 ? 'OUT_OF_STOCK' : 'AVAILABLE',
      },
    });
  }

  private present(item: any) {
    return {
      ...item,
      productName: item.product?.name,
      productSku: item.product?.sku,
      variantSku: item.variant?.sku,
      warehouseCode: item.warehouse?.code,
    };
  }
}
