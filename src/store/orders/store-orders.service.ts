import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { timingSafeEqual } from 'crypto';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { bestEffort } from '../../common/utils/best-effort';
import { collectionResponse, toSkipTake } from '../../common/utils/pagination';
import { resolveOrderBy } from '../../common/utils/sort';
import {
  CUSTOMER_CANCELLABLE,
  releaseReservation,
} from '../../orders/order-cancellation';
import { isPaid } from '../../orders/order-effects';
import { queueOrderEmail } from '../../orders/order-mail-queue';
import { OrderPaymentsService } from '../../payments/order-payments.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CustomerNotifierService } from '../../push/customer-notifier.service';
import { sha256 } from '../auth/customer-auth-codes.service';
import {
  canCustomerCancel,
  presentStoreOrder,
  STORE_ORDER_INCLUDE,
} from '../common/store-presenters';
import { StoreSettingsService } from '../common/store-settings.service';
import { StoreOrderQueryDto } from './dto/store-order.dto';
import { err } from '../../common/i18n/translate';

/** Who asks: the signed-in owner, or a guest holding the order's access token. */
type Requester = { customerId: string } | { guest: true };

const sameHash = (a: string, b: string) => {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
};

@Injectable()
export class StoreOrdersService {
  private readonly logger = new Logger(StoreOrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly notifier: CustomerNotifierService,
    private readonly store: StoreSettingsService,
    @Optional() private readonly payments?: OrderPaymentsService,
  ) {}

  async list(customerId: string, query: StoreOrderQueryDto) {
    const where: Prisma.OrderWhereInput = {
      customerId,
      status: query.status
        ? (query.status.toUpperCase() as OrderStatus)
        : undefined,
    };
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: STORE_ORDER_INCLUDE,
        orderBy: resolveOrderBy(query, {
          createdAt: 'createdAt',
          total: 'grandTotal',
          status: 'status',
        }),
        ...toSkipTake(query),
      }),
      this.prisma.order.count({ where }),
    ]);
    const methods = await this.store.methodNames(rows);
    return collectionResponse(
      rows.map((row) => presentStoreOrder(row, methods)),
      totalItems,
      query,
    );
  }

  async get(customerId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: STORE_ORDER_INCLUDE,
    });
    // Other customers' orders are indistinguishable from missing ones.
    if (!order) throw new NotFoundException(err('order.notFound'));
    return presentStoreOrder(order, await this.store.methodNames([order]));
  }

  cancel(
    customerId: string,
    orderId: string,
    reason: string | undefined,
    context: { requestId?: string; ip?: string } = {},
  ) {
    return this.cancelOrder(
      { id: orderId, customerId },
      { customerId },
      reason,
      context,
    );
  }

  /** Payment Sheet parameters to (re)try paying an unpaid online order. */
  async pay(customerId: string, orderId: string) {
    const owned = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      select: { id: true },
    });
    if (!owned) throw new NotFoundException(err('order.notFound'));
    return this.startPayment(orderId);
  }

  // ----------------------------------------------------------- guest orders

  /**
   * Checks a guest's access token against the order. A wrong or missing
   * token looks exactly like a missing order (404), so ids can't be probed.
   */
  async assertGuestAccess(orderId: string, token: string | undefined) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, guestAccessTokenHash: true },
    });
    if (
      !order?.guestAccessTokenHash ||
      !token ||
      token.length > 200 ||
      !sameHash(order.guestAccessTokenHash, sha256(token))
    ) {
      throw new NotFoundException(err('order.notFound'));
    }
  }

  async getForGuest(orderId: string, token: string | undefined) {
    await this.assertGuestAccess(orderId, token);
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: STORE_ORDER_INCLUDE,
    });
    return presentStoreOrder(order, await this.store.methodNames([order]));
  }

  async cancelForGuest(
    orderId: string,
    token: string | undefined,
    reason: string | undefined,
    context: { requestId?: string; ip?: string } = {},
  ) {
    await this.assertGuestAccess(orderId, token);
    return this.cancelOrder({ id: orderId }, { guest: true }, reason, context);
  }

  async payForGuest(orderId: string, token: string | undefined) {
    await this.assertGuestAccess(orderId, token);
    return this.startPayment(orderId);
  }

  // -------------------------------------------------------------- internals

  private async startPayment(orderId: string) {
    const payment = this.payments
      ? await this.payments.startPayment(orderId)
      : null;
    // Offline methods (cash on delivery…) have nothing to pay in the app.
    if (!payment) throw new ConflictException(err('payment.notPayable'));
    return { payment };
  }

  /**
   * Cancels an order under the customer rules (canCustomerCancel). A card
   * payment is refunded first (a refusal from Stripe leaves the order
   * untouched); an unpaid PaymentIntent is cancelled so it can't be paid.
   */
  private async cancelOrder(
    where: Prisma.OrderWhereInput,
    requester: Requester,
    reason: string | undefined,
    context: { requestId?: string; ip?: string },
  ) {
    const existing = await this.prisma.order.findFirst({
      where,
      include: {
        items: true,
        timeline: true,
        customer: { select: { email: true } },
      },
    });
    if (!existing) throw new NotFoundException(err('order.notFound'));
    if (!canCustomerCancel(existing)) {
      throw new ConflictException(err('order.cannotCancel'));
    }

    const settlement = this.payments
      ? await this.payments.settleCancellation(existing)
      : { refunded: false };

    // Paid entirely by gift card: the balance goes back with the cancellation.
    const refunded =
      settlement.refunded || (Boolean(existing.giftCardId) && isPaid(existing));
    const order = await this.prisma.$transaction(async (tx) => {
      // Conditional update: a concurrent staff status change wins cleanly.
      const claimed = await tx.order.updateMany({
        where: {
          ...where,
          ...CUSTOMER_CANCELLABLE,
          // Staff may record a cash payment at the same moment.
          ...(existing.paymentProvider
            ? {}
            : { paymentStatus: existing.paymentStatus }),
        },
        data: {
          status: 'CANCELLED',
          paymentDueAt: null,
          ...(refunded
            ? {
                paymentStatus: 'REFUNDED' as const,
                refundedTotal: existing.grandTotal,
              }
            : {}),
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException(err('order.cannotCancel'));
      }
      // Manual or seeded orders never took stock or a coupon use.
      await releaseReservation(tx, existing);
      await queueOrderEmail(tx, existing, 'order-cancelled');
      await tx.orderTimelineEvent.create({
        data: {
          orderId: existing.id,
          status: 'CANCELLED',
          note:
            reason?.trim() ||
            ('guest' in requester
              ? 'Cancelled by the guest buyer.'
              : 'Cancelled by the customer.'),
          metadata: {
            source: 'store',
            ...('customerId' in requester
              ? { customerId: requester.customerId }
              : { guest: true }),
            ...(settlement.refunded
              ? { refunded: true, refundId: settlement.refundId ?? null }
              : {}),
          },
        },
      });
      return tx.order.findUniqueOrThrow({
        where: { id: existing.id },
        include: STORE_ORDER_INCLUDE,
      });
    });

    await bestEffort(this.logger, `Audit of cancelled ${order.number}`, () =>
      this.audit.write({
        action: 'update',
        module: 'orders',
        targetId: order.id,
        targetLabel: order.number,
        metadata: {
          source: 'store',
          ...('customerId' in requester
            ? { customerId: requester.customerId }
            : { guest: true }),
          status: 'CANCELLED',
          reason,
          refunded: settlement.refunded,
        },
        requestId: context.requestId,
        ip: context.ip,
      }),
    );
    const customerId = order.customerId;
    if (customerId) {
      await bestEffort(this.logger, `Notification for ${order.number}`, () =>
        this.notifier.notify(customerId, {
          text: { key: 'orderCancelled', params: { number: order.number } },
          module: 'orders',
          targetId: order.id,
        }),
      );
    }
    return presentStoreOrder(order, await this.store.methodNames([order]));
  }
}
