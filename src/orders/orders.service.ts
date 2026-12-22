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
import { awardOrderPoints } from '../loyalty/loyalty-ledger';
import { OrderPaymentsService } from '../payments/order-payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerNotifierService } from '../push/customer-notifier.service';
import { StaffNotifierService } from '../push/staff-notifier.service';
import {
  OrderActionDto,
  OrderQueryDto,
  RefundRequestDto,
  UpdateOrderStatusDto,
} from './dto/order.dto';
import { ORDER_INCLUDE, presentOrder } from './order.presenter';
import { paidOffline } from './order-cancellation';
import { releaseOrderCredits } from './order-credits';
import { assertApproved, isPaid } from './order-effects';
import { queueOrderEmail, type OrderMailKind } from './order-mail-queue';
import { hasReservedStock } from './order-stock';
import { RefundsService } from './refunds.service';
import type { NotificationKey } from '../common/i18n/notifications';
import { err, orderStatusWord } from '../common/i18n/translate';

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

const CLEAR_REFUND_REQUEST = {
  refundRequestedAt: null,
  refundRequestReason: null,
  refundRequestedById: null,
};

/** The customer notification for each status an order can move to. */
const CUSTOMER_NOTIFICATIONS: Partial<Record<OrderStatus, NotificationKey>> = {
  PROCESSING: 'orderConfirmed',
  SHIPPED: 'orderShipped',
  DELIVERED: 'orderDelivered',
  CANCELLED: 'orderCancelled',
  REFUNDED: 'orderRefunded',
};

const STATUS_EMAILS: Partial<Record<OrderStatus, OrderMailKind>> = {
  SHIPPED: 'order-shipped',
  DELIVERED: 'order-delivered',
  CANCELLED: 'order-cancelled',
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
    @Optional() private readonly staff?: StaffNotifierService,
    @Optional() private readonly payments?: OrderPaymentsService,
    @Optional() private readonly refunds?: RefundsService,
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
    if (!order) throw new NotFoundException(err('order.notFound'));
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
    const delivered = status === 'DELIVERED';
    if (['PROCESSING', 'SHIPPED', 'DELIVERED'].includes(status))
      assertApproved(current);
    if (restock && this.refunds && paidOffline(current))
      throw new ConflictException(err('order.paidUseRefund'));
    // Cash on delivery: the courier collected the money with the parcel.
    const collected =
      delivered &&
      dto.paymentReceived === true &&
      !current.paymentProvider &&
      !isPaid(current);
    // Cancelling an online order refunds its card payment (or voids the
    // unpaid PaymentIntent) first; if Stripe refuses, nothing changes.
    const settlement =
      restock && this.payments
        ? await this.payments.settleCancellation(current)
        : {
            refunded: false as boolean,
            refundId: undefined as string | undefined,
          };

    const order = await this.prisma.$transaction(async (tx) => {
      await this.claim(tx, current, status);
      if (restock) {
        await this.restock(tx, current, actorId);
        await this.releaseCoupon(tx, current);
        await releaseOrderCredits(tx, current);
      }
      if (status === 'SHIPPED' || delivered) {
        // Marked by hand, without parcels: everything counts as shipped.
        await tx.$executeRaw`
          UPDATE "OrderItem" SET "shippedQuantity" = "quantity" - "refundedQuantity"
          WHERE "orderId" = ${id}::uuid AND "shippedQuantity" < "quantity" - "refundedQuantity"`;
        if (delivered) {
          await tx.shipment.updateMany({
            where: { orderId: id, status: 'SHIPPED' },
            data: { status: 'DELIVERED', deliveredAt: new Date() },
          });
        }
      }
      const giftCardOnly =
        restock && Boolean(current.giftCardId) && isPaid(current);
      const updated = await tx.order.update({
        where: { id },
        data: {
          status,
          ...(status === 'CANCELLED'
            ? { ...CLEAR_REFUND_REQUEST, paymentDueAt: null }
            : {}),
          ...(settlement.refunded || giftCardOnly
            ? {
                paymentStatus: 'REFUNDED' as const,
                refundedTotal: current.grandTotal,
              }
            : {}),
          ...(collected
            ? { paymentStatus: 'PAID' as const, paidAt: new Date() }
            : {}),
          ...(delivered ? { deliveredAt: new Date() } : {}),
          fulfillmentStatus: delivered ? 'FULFILLED' : undefined,
          internalNotes: dto.internalNotes,
          timeline: {
            create: {
              status,
              note: dto.note,
              actorId,
              metadata: restock
                ? {
                    restocked: true,
                    ...(settlement.refunded
                      ? {
                          refunded: true,
                          refundId: settlement.refundId ?? null,
                        }
                      : {}),
                  }
                : {},
            },
          },
        },
        include: ORDER_INCLUDE,
      });
      if (delivered) await awardOrderPoints(tx, id);
      const mail = STATUS_EMAILS[status];
      if (mail) await queueOrderEmail(tx, updated, mail);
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
    if (this.refunds && isPaid(current)) {
      const result = await this.refunds.create(
        id,
        { reason: dto.reason },
        { full: true, actorId, audit, internalNotes: dto.internalNotes },
      );
      return result.order;
    }
    // Never paid: close the order and take the goods back; no money moves.
    // Card payments are refunded through Stripe before anything changes
    // here; a refusal leaves the order as it was (502 payment.refundFailed).
    const stripeRefund = this.payments
      ? await this.payments.refundPaidOrder(current)
      : null;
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
          ...CLEAR_REFUND_REQUEST,
          internalNotes: dto.internalNotes,
          timeline: {
            create: {
              status: 'REFUNDED',
              note: dto.reason ?? 'Order refunded.',
              actorId,
              metadata: {
                restocked: true,
                ...(stripeRefund
                  ? { provider: 'stripe', refundId: stripeRefund.refundId }
                  : {}),
              },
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

  /**
   * Staff without refund rights ask a manager to refund the order. The order
   * keeps its status; managers see it in their approvals list and either
   * refund it (`refund`) or decline the request.
   */
  async requestRefund(
    id: string,
    dto: RefundRequestDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const current = await this.load(id);
    if (TERMINAL.includes(current.status)) {
      throw new ConflictException(
        err('order.cannotRefund', {
          status: orderStatusWord(current.status),
        }),
      );
    }
    const reason = dto.reason.trim();
    const order = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: {
          id,
          refundRequestedAt: null,
          status: { notIn: TERMINAL },
        },
        data: {
          refundRequestedAt: new Date(),
          refundRequestReason: reason,
          refundRequestedById: actorId,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException(err('order.refundAlreadyRequested'));
      }
      const updated = await tx.order.update({
        where: { id },
        data: {
          timeline: {
            create: {
              status: current.status,
              note: `Refund requested: ${reason}`,
              actorId,
              metadata: { refundRequest: 'requested' },
            },
          },
        },
        include: ORDER_INCLUDE,
      });
      await this.audit.write(
        {
          ...audit,
          action: 'update',
          module: 'orders',
          targetId: id,
          targetLabel: updated.number,
          metadata: { refundRequest: 'requested', reason },
        },
        tx,
      );
      return updated;
    });

    void this.staff?.notify({
      text: { key: 'refundRequest', params: { number: order.number, reason } },
      module: 'orders',
      targetId: order.id,
      audience: { module: 'orders', action: 'approve' },
      data: { refundRequest: true },
    });
    return presentOrder(order);
  }

  /** Closes an open refund request without refunding. */
  async declineRefundRequest(
    id: string,
    dto: OrderActionDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const current = await this.load(id);
    const order = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: { id, refundRequestedAt: { not: null } },
        data: CLEAR_REFUND_REQUEST,
      });
      if (claimed.count === 0) {
        throw new ConflictException(err('order.noOpenRefund'));
      }
      const updated = await tx.order.update({
        where: { id },
        data: {
          timeline: {
            create: {
              status: current.status,
              note: dto.reason
                ? `Refund request declined: ${dto.reason}`
                : 'Refund request declined.',
              actorId,
              metadata: { refundRequest: 'declined' },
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
          metadata: { refundRequest: 'declined', reason: dto.reason },
        },
        tx,
      );
      return updated;
    });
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
    if (!order) throw new NotFoundException(err('order.notFound'));
    return order;
  }

  private assertTransition(order: LoadedOrder, next: OrderStatus) {
    if (TERMINAL.includes(order.status) && order.status !== next) {
      throw new ConflictException(
        err('order.statusLocked', {
          status: orderStatusWord(order.status),
        }),
      );
    }
    if (TERMINAL.includes(order.status) && order.status === next) {
      throw new ConflictException(
        err('order.alreadyInStatus', {
          status: orderStatusWord(order.status),
        }),
      );
    }
    if (next === 'CANCELLED' && order.status === 'DELIVERED') {
      throw new ConflictException(err('order.deliveredCannotCancel'));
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
      throw new ConflictException(err('order.changedConcurrently'));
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
      if (!item.productId || item.quantity <= (item.restockedQuantity ?? 0))
        continue;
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
        delta: item.quantity - (item.restockedQuantity ?? 0),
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
    const key = CUSTOMER_NOTIFICATIONS[status];
    if (!order.customerId || !key || !this.notifier) return;
    this.notifier
      .notify(order.customerId, {
        text: { key, params: { number: order.number } },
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
      assignedToId: query.assignedToId,
      source: query.source,
      createdAt:
        query.from || query.to
          ? {
              gte: query.from ? new Date(query.from) : undefined,
              lt: query.to ? new Date(query.to) : undefined,
            }
          : undefined,
      ...(query.awaitingApproval
        ? {
            requiresApproval: true,
            approvedAt: null,
            status: { notIn: TERMINAL },
          }
        : {}),
      refundRequestedAt:
        query.refundRequested === true
          ? { not: null }
          : query.refundRequested === false
            ? null
            : undefined,
      OR: search
        ? [
            { number: search },
            { customer: { name: search } },
            { customer: { email: search } },
            // Guest-checkout orders have no customer; their buyer is stored on the order.
            { guestName: search },
            { guestEmail: search },
          ]
        : undefined,
    };
  }
}
