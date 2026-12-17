import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { csvExport, toCsv } from '../common/utils/csv';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { applyStockDelta } from '../inventory/stock-ledger';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerNotifierService } from '../push/customer-notifier.service';
import {
  OrderActionDto,
  OrderQueryDto,
  UpdateOrderStatusDto,
} from './dto/order.dto';
import { ORDER_INCLUDE, presentOrder } from './order.presenter';
import { hasReservedStock } from './order-stock';

const SORT_FIELDS = {
  orderNumber: 'number',
  number: 'number',
  total: 'grandTotal',
  grandTotal: 'grandTotal',
  status: 'status',
  paymentStatus: 'paymentStatus',
  fulfillmentStatus: 'fulfillmentStatus',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
};

const TERMINAL: OrderStatus[] = ['CANCELLED', 'REFUNDED'];

const CUSTOMER_MESSAGES: Partial<
  Record<OrderStatus, (number: string) => { title: string; body: string }>
> = {
  PROCESSING: (n) => ({
    title: 'Order confirmed',
    body: `Your order ${n} is being prepared.`,
  }),
  SHIPPED: (n) => ({
    title: 'Order shipped',
    body: `Your order ${n} is on its way.`,
  }),
  DELIVERED: (n) => ({
    title: 'Order delivered',
    body: `Your order ${n} has been delivered.`,
  }),
  CANCELLED: (n) => ({
    title: 'Order cancelled',
    body: `Your order ${n} has been cancelled.`,
  }),
  REFUNDED: (n) => ({
    title: 'Order refunded',
    body: `A refund for order ${n} has been issued.`,
  }),
};

type LoadedOrder = Prisma.OrderGetPayload<{
  include: { items: true; timeline: true };
}>;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    @Optional() private readonly notifier?: CustomerNotifierService,
  ) {}

  async list(query: OrderQueryDto) {
    const where = this.buildWhere(query);
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: ORDER_INCLUDE,
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.order.count({ where }),
    ]);
    return collectionResponse(rows.map(presentOrder), totalItems, query);
  }

  async get(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: ORDER_INCLUDE,
    });
    if (!order) throw new NotFoundException('Order not found.');
    return presentOrder(order);
  }

  async updateStatus(
    id: string,
    dto: UpdateOrderStatusDto,
    actorId: string | undefined,
    audit: AuditLogInput,
  ) {
    const status = dto.status.toUpperCase() as OrderStatus;
    if (status === 'REFUNDED') {
      return this.refund(
        id,
        { reason: dto.note, internalNotes: dto.internalNotes },
        actorId,
        audit,
      );
    }

    const current = await this.load(id);
    this.assertTransition(current, status);
    const restock = status === 'CANCELLED';

    const order = await this.prisma.$transaction(async (tx) => {
      await this.claim(tx, current, status);
      if (restock) {
        await this.restock(tx, current, actorId);
        await this.releaseCoupon(tx, current);
      }
      const updated = await tx.order.update({
        where: { id },
        data: {
          status,
          fulfillmentStatus: status === 'DELIVERED' ? 'FULFILLED' : undefined,
          internalNotes: dto.internalNotes,
          timeline: {
            create: {
              status,
              note: dto.note,
              actorId,
              metadata: restock ? { restocked: true } : {},
            },
          },
        },
        include: ORDER_INCLUDE,
      });
      await this.audit.write(
        {
          ...audit,
          action: status === 'DELIVERED' ? 'approve' : 'update',
          module: 'orders',
          targetId: id,
          targetLabel: updated.number,
          metadata: { from: current.status, status, note: dto.note },
        },
        tx,
      );
      return updated;
    });

    if (status !== current.status) this.notifyCustomer(order, status);
    return presentOrder(order);
  }

  async cancel(
    id: string,
    dto: OrderActionDto,
    actorId: string | undefined,
    audit: AuditLogInput,
  ) {
    return this.updateStatus(
      id,
      {
        status: 'cancelled',
        note: dto.reason ?? 'Order cancelled.',
        internalNotes: dto.internalNotes,
      },
      actorId,
      audit,
    );
  }

  async refund(
    id: string,
    dto: OrderActionDto,
    actorId: string | undefined,
    audit: AuditLogInput,
  ) {
    const current = await this.load(id);
    this.assertTransition(current, 'REFUNDED');
    // A cancelled order was already restocked and is terminal, so reaching
    // this point means the items are still counted as sold.
    const order = await this.prisma.$transaction(async (tx) => {
      await this.claim(tx, current, 'REFUNDED');
      await this.restock(tx, current, actorId);
      const updated = await tx.order.update({
        where: { id },
        data: {
          status: 'REFUNDED',
          paymentStatus: 'REFUNDED',
          internalNotes: dto.internalNotes,
          timeline: {
            create: {
              status: 'REFUNDED',
              note: dto.reason ?? 'Order refunded.',
              actorId,
              metadata: { restocked: true },
            },
          },
        },
        include: ORDER_INCLUDE,
      });
      await this.audit.write(
        {
          ...audit,
          action: 'approve',
          module: 'orders',
          targetId: id,
          targetLabel: updated.number,
          metadata: {
            from: current.status,
            paymentStatus: 'REFUNDED',
            reason: dto.reason,
          },
        },
        tx,
      );
      return updated;
    });

    this.notifyCustomer(order, 'REFUNDED');
    return presentOrder(order);
  }

  async export(query: OrderQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.order.findMany({
      where: this.buildWhere(query),
      include: ORDER_INCLUDE,
      take: 5000,
      orderBy: resolveOrderBy(query, SORT_FIELDS),
    });
    await this.audit.write({ ...audit, action: 'export', module: 'orders' });
    return csvExport(
      `orders-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(rows.map(presentOrder), [
        { key: 'id', header: 'ID' },
        { key: 'orderNumber', header: 'Number' },
        { key: 'customerName', header: 'Customer' },
        {
          key: 'customerEmail',
          header: 'Customer Email',
          value: (row) => row.customer.email,
        },
        { key: 'status', header: 'Status' },
        { key: 'paymentStatus', header: 'Payment Status' },
        { key: 'fulfillmentStatus', header: 'Fulfillment Status' },
        { key: 'total', header: 'Grand Total' },
        { key: 'createdAt', header: 'Created At' },
      ]),
    );
  }

  private async load(id: string): Promise<LoadedOrder> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { items: true, timeline: true },
    });
    if (!order) throw new NotFoundException('Order not found.');
    return order;
  }

  private assertTransition(order: LoadedOrder, next: OrderStatus) {
    if (TERMINAL.includes(order.status) && order.status !== next) {
      throw new ConflictException(
        `Order is ${order.status.toLowerCase()} and can no longer change status.`,
      );
    }
    if (TERMINAL.includes(order.status) && order.status === next) {
      throw new ConflictException(
        `Order is already ${order.status.toLowerCase()}.`,
      );
    }
    if (next === 'CANCELLED' && order.status === 'DELIVERED') {
      throw new ConflictException(
        'Delivered orders cannot be cancelled. Issue a refund instead.',
      );
    }
  }

  /**
   * Moves the order to its next status only if nobody changed it since it was
   * loaded. Done before restocking, so two simultaneous cancels or refunds
   * cannot both return the same items to stock.
   */
  private async claim(
    tx: Prisma.TransactionClient,
    order: LoadedOrder,
    next: OrderStatus,
  ) {
    const claimed = await tx.order.updateMany({
      where: { id: order.id, status: order.status },
      data: { status: next },
    });
    if (claimed.count === 0) {
      throw new ConflictException(
        'The order was changed by someone else. Reload it and try again.',
      );
    }
  }

  /** Gives back the coupon use claimed at checkout, as customer cancels do. */
  private async releaseCoupon(
    tx: Prisma.TransactionClient,
    order: LoadedOrder,
  ) {
    if (!order.couponCode || !hasReservedStock(order)) return;
    await tx.coupon.updateMany({
      where: { code: order.couponCode, usageCount: { gt: 0 } },
      data: { usageCount: { decrement: 1 } },
    });
  }

  /**
   * Returns the order's items to stock; skips items whose product was deleted.
   * Only orders whose placement took stock out (storefront checkout marks its
   * first timeline event with `stockReserved`) are restocked, so manual,
   * imported or seeded orders never inflate inventory on cancel/refund.
   */
  private async restock(
    tx: Prisma.TransactionClient,
    order: LoadedOrder,
    actorId: string | undefined,
  ) {
    if (!hasReservedStock(order)) return;
    for (const item of order.items) {
      if (!item.productId) continue;
      const exists = await tx.product.findUnique({
        where: { id: item.productId },
        select: { id: true },
      });
      if (!exists) continue;
      const variantExists = item.variantId
        ? await tx.productVariant.findUnique({
            where: { id: item.variantId },
            select: { id: true },
          })
        : null;
      await applyStockDelta(tx, {
        productId: item.productId,
        variantId: variantExists ? item.variantId : null,
        delta: item.quantity,
        type: 'RETURN',
        reason: 'order-return',
        note: `Order ${order.number}`,
        actorId: actorId ?? null,
      });
    }
  }

  private notifyCustomer(
    order: { id: string; number: string; customerId: string | null },
    status: OrderStatus,
  ) {
    const message = CUSTOMER_MESSAGES[status];
    if (!order.customerId || !message || !this.notifier) return;
    this.notifier
      .notify(order.customerId, {
        ...message(order.number),
        module: 'orders',
        targetId: order.id,
        data: { orderId: order.id, status: status.toLowerCase() },
      })
      .catch((error: unknown) =>
        this.logger.warn(
          `Customer notification failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
  }

  private buildWhere(query: OrderQueryDto): Prisma.OrderWhereInput {
    const search = containsInsensitive(query.search);
    const statuses = [
      ...(query.statuses ?? []),
      ...(query.status ? [query.status] : []),
    ].map((status) => status.toUpperCase() as OrderStatus);
    return {
      status: statuses.length ? { in: statuses } : undefined,
      paymentStatus: query.paymentStatus?.toUpperCase() as any,
      fulfillmentStatus: query.fulfillmentStatus?.toUpperCase() as any,
      customerId: query.customerId,
      OR: search
        ? [
            { number: search },
            { customer: { name: search } },
            { customer: { email: search } },
          ]
        : undefined,
    };
  }
}
