import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, PurchaseOrderStatus } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import type { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { err } from '../common/i18n/translate';
import { bulkResult } from '../common/utils/bulk';
import { roundMoney, toNumber } from '../common/utils/number';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { PrismaService } from '../prisma/prisma.service';
import { nextSequenceValue } from '../store/invoices/invoices.service';
import type {
  CreatePurchaseOrderDto,
  CreateStocktakeDto,
  CreateSupplierDto,
  CreateTransferDto,
  PurchaseLineDto,
  PurchaseOrderQueryDto,
  ReceivePurchaseOrderDto,
  SaveCountsDto,
  StockLineDto,
  SupplierQueryDto,
  UpdatePurchaseOrderDto,
  UpdateSupplierDto,
} from './dto/stock-operations.dto';
import { applyStockDelta } from './stock-ledger';

type Tx = Prisma.TransactionClient;
const TRANSACTION = { timeout: 30_000 };

const PURCHASE_INCLUDE = {
  supplier: { select: { id: true, name: true } },
  items: { orderBy: { sku: 'asc' as const } },
};
type LoadedPurchase = Prisma.PurchaseOrderGetPayload<{
  include: typeof PURCHASE_INCLUDE;
}>;

const presentPurchase = (order: LoadedPurchase) => {
  const items = order.items.map((item) => ({
    ...item,
    unitCost: toNumber(item.unitCost),
    lineTotal: roundMoney(toNumber(item.unitCost) * item.quantity),
  }));
  return {
    ...order,
    status: order.status.toLowerCase(),
    items,
    total: roundMoney(items.reduce((sum, item) => sum + item.lineTotal, 0)),
  };
};

const number = async (tx: Tx, prefix: string, sequence: string) =>
  `${prefix}-${String(await nextSequenceValue(tx, sequence)).padStart(6, '0')}`;

/** Suppliers, purchase orders, transfers between warehouses and stock counts. */
@Injectable()
export class StockOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  // ------------------------------------------------------------- suppliers

  async suppliers(query: SupplierQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.SupplierWhereInput = {
      active: query.active,
      OR: search
        ? [{ name: search }, { contactName: search }, { email: search }]
        : undefined,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.supplier.findMany({
        where,
        include: { _count: { select: { purchaseOrders: true } } },
        orderBy: resolveOrderBy(query, {
          name: 'name',
          createdAt: 'createdAt',
        }),
        ...toSkipTake(query),
      }),
      this.prisma.supplier.count({ where }),
    ]);
    return collectionResponse(rows, total, query);
  }

  async supplier(id: string) {
    const supplier = await this.prisma.supplier.findUnique({ where: { id } });
    if (!supplier) throw new NotFoundException(err('supplier.notFound'));
    return supplier;
  }

  async createSupplier(dto: CreateSupplierDto, audit: AuditLogInput) {
    const supplier = await this.prisma.supplier.create({
      data: { ...dto, name: dto.name.trim() },
    });
    await this.log(audit, 'create', 'supplier', supplier.id, supplier.name);
    return supplier;
  }

  async updateSupplier(
    id: string,
    dto: UpdateSupplierDto,
    audit: AuditLogInput,
  ) {
    await this.supplier(id);
    const supplier = await this.prisma.supplier.update({
      where: { id },
      data: { ...dto, name: dto.name?.trim() },
    });
    await this.log(audit, 'update', 'supplier', id, supplier.name);
    return supplier;
  }

  async deleteSupplier(id: string, audit: AuditLogInput) {
    const supplier = await this.supplier(id);
    const used = await this.prisma.purchaseOrder.count({
      where: { supplierId: id },
    });
    if (used) throw new ConflictException(err('supplier.inUse'));
    await this.prisma.supplier.delete({ where: { id } });
    await this.log(audit, 'delete', 'supplier', id, supplier.name);
    return bulkResult([id], [id]);
  }

  // ------------------------------------------------------- purchase orders

  async purchaseOrders(query: PurchaseOrderQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.PurchaseOrderWhereInput = {
      status: query.status?.toUpperCase() as PurchaseOrderStatus | undefined,
      supplierId: query.supplierId,
      OR: search
        ? [{ number: search }, { supplier: { name: search } }]
        : undefined,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.purchaseOrder.findMany({
        where,
        include: PURCHASE_INCLUDE,
        orderBy: resolveOrderBy(query, {
          number: 'number',
          status: 'status',
          expectedAt: 'expectedAt',
          createdAt: 'createdAt',
        }),
        ...toSkipTake(query),
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    return collectionResponse(rows.map(presentPurchase), total, query);
  }

  async purchaseOrder(id: string) {
    return presentPurchase(await this.loadPurchase(this.prisma, id));
  }

  async createPurchaseOrder(dto: CreatePurchaseOrderDto, audit: AuditLogInput) {
    const order = await this.prisma.$transaction(async (tx) => {
      await this.checkPurchase(tx, dto);
      return tx.purchaseOrder.create({
        data: {
          number: await number(tx, 'PO', 'purchase-order'),
          supplierId: dto.supplierId,
          warehouseId: dto.warehouseId,
          expectedAt: dto.expectedAt ? new Date(dto.expectedAt) : null,
          notes: dto.notes,
          createdById: audit.actorId,
          items: { create: await this.purchaseLines(tx, dto.items) },
        },
        include: PURCHASE_INCLUDE,
      });
    }, TRANSACTION);
    await this.log(audit, 'create', 'purchase-order', order.id, order.number);
    return presentPurchase(order);
  }

  /** Drafts only; once ordered, the supplier has the list. */
  async updatePurchaseOrder(
    id: string,
    dto: UpdatePurchaseOrderDto,
    audit: AuditLogInput,
  ) {
    const order = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, 'PurchaseOrder', id);
      const current = await this.loadPurchase(tx, id);
      if (current.status !== 'DRAFT')
        throw new ConflictException(err('purchase.wrongStatus'));
      await this.checkPurchase(tx, dto);
      return tx.purchaseOrder.update({
        where: { id },
        data: {
          supplierId: dto.supplierId,
          warehouseId: dto.warehouseId,
          expectedAt:
            dto.expectedAt === undefined
              ? undefined
              : dto.expectedAt
                ? new Date(dto.expectedAt)
                : null,
          notes: dto.notes,
          items: dto.items && {
            deleteMany: {},
            create: await this.purchaseLines(tx, dto.items),
          },
        },
        include: PURCHASE_INCLUDE,
      });
    }, TRANSACTION);
    await this.log(audit, 'update', 'purchase-order', id, order.number);
    return presentPurchase(order);
  }

  /** Marks it sent to the supplier; its units show as incoming stock. */
  async orderPurchase(id: string, audit: AuditLogInput) {
    const order = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, 'PurchaseOrder', id);
      const current = await this.loadPurchase(tx, id);
      if (current.status !== 'DRAFT')
        throw new ConflictException(err('purchase.wrongStatus'));
      for (const item of current.items)
        await this.changeIncoming(tx, current.warehouseId, item, item.quantity);
      return tx.purchaseOrder.update({
        where: { id },
        data: { status: 'ORDERED', orderedAt: new Date() },
        include: PURCHASE_INCLUDE,
      });
    }, TRANSACTION);
    await this.log(audit, 'update', 'purchase-order', id, order.number, {
      status: 'ordered',
    });
    return presentPurchase(order);
  }

  async receivePurchase(
    id: string,
    dto: ReceivePurchaseOrderDto,
    audit: AuditLogInput,
  ) {
    const order = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, 'PurchaseOrder', id);
      const current = await this.loadPurchase(tx, id);
      if (!['ORDERED', 'PARTIALLY_RECEIVED'].includes(current.status))
        throw new ConflictException(err('purchase.wrongStatus'));
      const wanted = new Map<string, number>();
      for (const line of dto.items ??
        current.items.map((item) => ({
          itemId: item.id,
          quantity: item.quantity - item.receivedQuantity,
        })))
        wanted.set(line.itemId, (wanted.get(line.itemId) ?? 0) + line.quantity);

      for (const [itemId, quantity] of wanted) {
        const item = current.items.find((row) => row.id === itemId);
        if (!item) throw new NotFoundException(err('purchase.notFound'));
        const open = item.quantity - item.receivedQuantity;
        if (quantity > open) {
          throw new BadRequestException(
            err('purchase.tooMany', { name: item.name, count: open }),
          );
        }
        if (quantity === 0) continue;
        await applyStockDelta(tx, {
          productId: item.productId,
          variantId: item.variantId,
          warehouseId: current.warehouseId,
          delta: quantity,
          type: 'RESTOCK',
          reason: 'purchase-order',
          note: current.number,
          actorId: audit.actorId,
        });
        await this.changeIncoming(tx, current.warehouseId, item, -quantity);
        await tx.purchaseOrderItem.update({
          where: { id: itemId },
          data: { receivedQuantity: { increment: quantity } },
        });
        if (dto.updateCostPrices) {
          await tx.product.updateMany({
            where: { id: item.productId },
            data: { costPrice: item.unitCost },
          });
        }
      }
      const done = current.items.every(
        (item) =>
          item.receivedQuantity + (wanted.get(item.id) ?? 0) >= item.quantity,
      );
      return tx.purchaseOrder.update({
        where: { id },
        data: {
          status: done ? 'RECEIVED' : 'PARTIALLY_RECEIVED',
          receivedAt: done ? new Date() : undefined,
        },
        include: PURCHASE_INCLUDE,
      });
    }, TRANSACTION);
    await this.log(audit, 'update', 'purchase-order', id, order.number, {
      status: order.status.toLowerCase(),
    });
    return presentPurchase(order);
  }

  /** Stops waiting for whatever has not arrived. Received stock stays. */
  async cancelPurchase(id: string, audit: AuditLogInput) {
    const order = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, 'PurchaseOrder', id);
      const current = await this.loadPurchase(tx, id);
      if (['RECEIVED', 'CANCELLED'].includes(current.status))
        throw new ConflictException(err('purchase.wrongStatus'));
      if (current.status !== 'DRAFT') {
        for (const item of current.items)
          await this.changeIncoming(
            tx,
            current.warehouseId,
            item,
            item.receivedQuantity - item.quantity,
          );
      }
      return tx.purchaseOrder.update({
        where: { id },
        data: { status: 'CANCELLED' },
        include: PURCHASE_INCLUDE,
      });
    }, TRANSACTION);
    await this.log(audit, 'update', 'purchase-order', id, order.number, {
      status: 'cancelled',
    });
    return presentPurchase(order);
  }

  // -------------------------------------------------------------- transfers

  async transfers(query: PaginationQueryDto) {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.stockTransfer.findMany({
        orderBy: { createdAt: 'desc' },
        ...toSkipTake(query),
      }),
      this.prisma.stockTransfer.count(),
    ]);
    const warehouses = await this.prisma.warehouse.findMany({
      select: { id: true, name: true },
    });
    const name = (id: string) =>
      warehouses.find((warehouse) => warehouse.id === id)?.name ?? '';
    return collectionResponse(
      rows.map((row) => ({
        ...row,
        fromWarehouseName: name(row.fromWarehouseId),
        toWarehouseName: name(row.toWarehouseId),
      })),
      total,
      query,
    );
  }

  /** Moves units between warehouses; what the shop can sell stays the same. */
  async transfer(dto: CreateTransferDto, audit: AuditLogInput) {
    if (dto.fromWarehouseId === dto.toWarehouseId)
      throw new BadRequestException(err('transfer.sameWarehouse'));
    const transfer = await this.prisma.$transaction(async (tx) => {
      await this.checkWarehouse(tx, dto.fromWarehouseId);
      await this.checkWarehouse(tx, dto.toWarehouseId);
      const lines = await this.describeLines(tx, dto.items);
      const label = await number(tx, 'TR', 'stock-transfer');
      for (const line of lines) {
        const source = await this.item(tx, dto.fromWarehouseId, line);
        const taken = source
          ? await tx.inventoryItem.updateMany({
              where: { id: source.id, quantity: { gte: line.quantity } },
              data: { quantity: { decrement: line.quantity } },
            })
          : { count: 0 };
        if (!source || !taken.count) {
          throw new BadRequestException(
            err('transfer.notEnough', {
              name: line.name,
              count: Math.max(0, source?.quantity ?? 0),
            }),
          );
        }
        const target =
          (await this.item(tx, dto.toWarehouseId, line)) ??
          (await tx.inventoryItem.create({
            data: {
              warehouseId: dto.toWarehouseId,
              productId: line.variantId ? null : line.productId,
              variantId: line.variantId,
            },
          }));
        await tx.inventoryItem.update({
          where: { id: target.id },
          data: { quantity: { increment: line.quantity } },
        });
        for (const [item, delta] of [
          [source, -line.quantity],
          [target, line.quantity],
        ] as const) {
          const { quantity } = await tx.inventoryItem.findUniqueOrThrow({
            where: { id: item.id },
            select: { quantity: true },
          });
          await tx.stockMovement.create({
            data: {
              inventoryItemId: item.id,
              productId: line.productId,
              variantId: line.variantId,
              warehouseId: item.warehouseId,
              type: 'TRANSFER',
              quantity: delta,
              quantityBefore: quantity - delta,
              quantityAfter: quantity,
              reason: 'transfer',
              note: label,
              actorId: audit.actorId,
            },
          });
        }
      }
      return tx.stockTransfer.create({
        data: {
          number: label,
          fromWarehouseId: dto.fromWarehouseId,
          toWarehouseId: dto.toWarehouseId,
          note: dto.note,
          createdById: audit.actorId,
          items: lines,
        },
      });
    }, TRANSACTION);
    await this.log(audit, 'create', 'transfer', transfer.id, transfer.number);
    return transfer;
  }

  // ------------------------------------------------------------ stock counts

  async stocktakes(query: PaginationQueryDto) {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.stocktake.findMany({
        orderBy: { createdAt: 'desc' },
        include: { _count: { select: { items: true } } },
        ...toSkipTake(query),
      }),
      this.prisma.stocktake.count(),
    ]);
    return collectionResponse(
      rows.map((row) => ({ ...row, status: row.status.toLowerCase() })),
      total,
      query,
    );
  }

  async stocktake(id: string) {
    const row = await this.prisma.stocktake.findUnique({
      where: { id },
      include: { items: { orderBy: { sku: 'asc' } } },
    });
    if (!row) throw new NotFoundException(err('stocktake.notFound'));
    return {
      ...row,
      status: row.status.toLowerCase(),
      items: row.items.map((item) => ({
        ...item,
        difference: item.counted === null ? null : item.counted - item.expected,
      })),
    };
  }

  /** Opens a count with every item the warehouse stocks. */
  async startStocktake(dto: CreateStocktakeDto, audit: AuditLogInput) {
    const created = await this.prisma.$transaction(async (tx) => {
      // Two people starting at once must not both get a count.
      await tx.$queryRaw`SELECT "id" FROM "Warehouse" WHERE "id" = ${dto.warehouseId}::uuid FOR UPDATE`;
      await this.checkWarehouse(tx, dto.warehouseId);
      const open = await tx.stocktake.count({
        where: { warehouseId: dto.warehouseId, status: 'OPEN' },
      });
      if (open) throw new ConflictException(err('stocktake.alreadyOpen'));
      const stock = await tx.inventoryItem.findMany({
        where: { warehouseId: dto.warehouseId },
        include: {
          product: { select: { name: true, sku: true } },
          variant: {
            select: {
              name: true,
              sku: true,
              product: { select: { name: true } },
            },
          },
        },
      });
      return tx.stocktake.create({
        data: {
          number: await number(tx, 'ST', 'stocktake'),
          warehouseId: dto.warehouseId,
          note: dto.note,
          createdById: audit.actorId,
          items: {
            create: stock.map((item) => ({
              inventoryItemId: item.id,
              name: item.variant
                ? `${item.variant.product.name} (${item.variant.name})`
                : (item.product?.name ?? ''),
              sku: item.variant?.sku ?? item.product?.sku ?? '',
              expected: item.quantity,
            })),
          },
        },
      });
    }, TRANSACTION);
    await this.log(audit, 'create', 'stocktake', created.id, created.number);
    return this.stocktake(created.id);
  }

  /** Saves counts so far; the difference is against the stock at this moment. */
  async saveCounts(id: string, dto: SaveCountsDto) {
    await this.prisma.$transaction(async (tx) => {
      await this.openStocktake(tx, id);
      for (const { itemId, counted } of dto.counts) {
        const line = await tx.stocktakeItem.findFirst({
          where: { id: itemId, stocktakeId: id },
        });
        if (!line) throw new NotFoundException(err('stocktake.notFound'));
        const stock = await tx.inventoryItem.findUnique({
          where: { id: line.inventoryItemId },
          select: { quantity: true },
        });
        await tx.stocktakeItem.update({
          where: { id: itemId },
          data: { counted, expected: stock?.quantity ?? line.expected },
        });
      }
    }, TRANSACTION);
    return this.stocktake(id);
  }

  /** Books the differences. Lines nobody counted stay as they are. */
  async completeStocktake(id: string, audit: AuditLogInput) {
    await this.prisma.$transaction(async (tx) => {
      const count = await this.openStocktake(tx, id);
      const lines = await tx.stocktakeItem.findMany({
        where: { stocktakeId: id, counted: { not: null } },
      });
      for (const line of lines) {
        const delta = (line.counted ?? 0) - line.expected;
        if (!delta) continue;
        const item = await tx.inventoryItem.findUnique({
          where: { id: line.inventoryItemId },
          include: { variant: { select: { productId: true } } },
        });
        const productId = item?.productId ?? item?.variant?.productId;
        // Deleted since the count started.
        if (!item || !productId) continue;
        await applyStockDelta(tx, {
          productId,
          variantId: item.variantId,
          warehouseId: item.warehouseId,
          delta,
          type: 'ADJUSTMENT',
          reason: 'cycle-count',
          note: count.number,
          actorId: audit.actorId,
        });
      }
      await tx.stocktake.update({
        where: { id },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
    }, TRANSACTION);
    const result = await this.stocktake(id);
    await this.log(audit, 'approve', 'stocktake', id, result.number);
    return result;
  }

  async cancelStocktake(id: string, audit: AuditLogInput) {
    await this.prisma.$transaction(async (tx) => {
      await this.openStocktake(tx, id);
      await tx.stocktake.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
    });
    const result = await this.stocktake(id);
    await this.log(audit, 'update', 'stocktake', id, result.number, {
      status: 'cancelled',
    });
    return result;
  }

  // -------------------------------------------------------------- internals

  private lock(tx: Tx, table: 'PurchaseOrder' | 'Stocktake', id: string) {
    return table === 'PurchaseOrder'
      ? tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${id}::uuid FOR UPDATE`
      : tx.$queryRaw`SELECT "id" FROM "Stocktake" WHERE "id" = ${id}::uuid FOR UPDATE`;
  }

  private async openStocktake(tx: Tx, id: string) {
    await this.lock(tx, 'Stocktake', id);
    const row = await tx.stocktake.findUnique({ where: { id } });
    if (!row) throw new NotFoundException(err('stocktake.notFound'));
    if (row.status !== 'OPEN')
      throw new ConflictException(err('stocktake.closed'));
    return row;
  }

  private async loadPurchase(tx: Tx, id: string) {
    const order = await tx.purchaseOrder.findUnique({
      where: { id },
      include: PURCHASE_INCLUDE,
    });
    if (!order) throw new NotFoundException(err('purchase.notFound'));
    return order;
  }

  private async checkPurchase(tx: Tx, dto: UpdatePurchaseOrderDto) {
    if (dto.supplierId) {
      const supplier = await tx.supplier.findUnique({
        where: { id: dto.supplierId },
      });
      if (!supplier) throw new BadRequestException(err('supplier.notFound'));
    }
    if (dto.warehouseId) await this.checkWarehouse(tx, dto.warehouseId);
  }

  private async checkWarehouse(tx: Tx, id: string) {
    const warehouse = await tx.warehouse.findFirst({
      where: { id, active: true },
      select: { id: true },
    });
    if (!warehouse) throw new BadRequestException(err('warehouse.notFound'));
  }

  private async purchaseLines(tx: Tx, items: PurchaseLineDto[]) {
    const described = await this.describeLines(tx, items);
    return described.map((line, index) => ({
      ...line,
      unitCost: items[index].unitCost,
    }));
  }

  /** Adds name and SKU, and checks that products and options belong together. */
  private async describeLines(tx: Tx, items: StockLineDto[]) {
    const products = await tx.product.findMany({
      where: { id: { in: items.map((item) => item.productId) } },
      select: {
        id: true,
        name: true,
        sku: true,
        variants: { select: { id: true, name: true, sku: true } },
      },
    });
    return items.map((item) => {
      const product = products.find((row) => row.id === item.productId);
      if (!product) throw new BadRequestException(err('product.notFound'));
      const variant = product.variants.find((row) => row.id === item.variantId);
      if (item.variantId && !variant)
        throw new BadRequestException(err('product.variantMismatch'));
      if (product.variants.length && !variant)
        throw new BadRequestException(err('cart.chooseProductOption'));
      return {
        productId: product.id,
        variantId: variant?.id ?? null,
        name: variant ? `${product.name} (${variant.name})` : product.name,
        sku: variant?.sku ?? product.sku,
        quantity: item.quantity,
      };
    });
  }

  private item(
    tx: Tx,
    warehouseId: string,
    line: { productId: string; variantId: string | null },
  ) {
    return tx.inventoryItem.findFirst({
      where: {
        warehouseId,
        productId: line.variantId ? null : line.productId,
        variantId: line.variantId,
      },
    });
  }

  private async changeIncoming(
    tx: Tx,
    warehouseId: string,
    line: { productId: string; variantId: string | null },
    delta: number,
  ) {
    if (!delta) return;
    const item = await this.item(tx, warehouseId, line);
    if (item) {
      await tx.inventoryItem.update({
        where: { id: item.id },
        data: { incoming: Math.max(0, item.incoming + delta) },
      });
    } else if (delta > 0) {
      const exists = line.variantId
        ? await tx.productVariant.count({ where: { id: line.variantId } })
        : await tx.product.count({ where: { id: line.productId } });
      if (exists) {
        await tx.inventoryItem.create({
          data: {
            warehouseId,
            productId: line.variantId ? null : line.productId,
            variantId: line.variantId,
            incoming: delta,
          },
        });
      }
    }
  }

  private log(
    audit: AuditLogInput,
    action: string,
    entity: string,
    targetId: string,
    targetLabel: string,
    metadata: Record<string, unknown> = {},
  ) {
    return this.audit.write({
      ...audit,
      action,
      module: 'inventory',
      targetId,
      targetLabel,
      metadata: { entity, ...metadata },
    });
  }
}
