import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { err } from '../common/i18n/translate';
import { toNumber } from '../common/utils/number';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerNotifierService } from '../push/customer-notifier.service';
import { StaffNotifierService } from '../push/staff-notifier.service';
import {
  StripeGateway,
  toMinorUnits,
  type StripeEvent,
  type StripePaymentIntent,
} from './stripe.gateway';

export const STRIPE_PROVIDER = 'stripe';

/** Payment methods whose provider is "stripe" are paid online, in the app. */
export const isOnlineProvider = (provider: string | null | undefined) =>
  provider === STRIPE_PROVIDER;

/** Order statuses a Stripe order can still be paid in. */
export const PAYABLE_PAYMENT_STATUSES = ['PENDING', 'FAILED'] as const;

export const canPayOnline = (order: {
  paymentProvider?: string | null;
  status: string;
  paymentStatus: string;
}) =>
  isOnlineProvider(order.paymentProvider) &&
  order.status === 'PENDING' &&
  (PAYABLE_PAYMENT_STATUSES as readonly string[]).includes(order.paymentStatus);

/** What the app passes to Stripe's Payment Sheet (initPaymentSheet). */
export interface PaymentSheetParams {
  provider: 'stripe';
  paymentIntentId: string;
  clientSecret: string;
  publishableKey: string;
  /** Present for signed-in customers: lets the sheet save and reuse cards. */
  customerId?: string;
  ephemeralKey?: string;
}

/** PaymentIntent states in which the app can still (re)try paying it. */
const REUSABLE_INTENT = new Set([
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
]);

export interface PaymentOrder {
  id: string;
  number: string;
  customerId: string | null;
  status: string;
  paymentStatus: string;
  paymentProvider: string | null;
  paymentIntentId: string | null;
  grandTotal: unknown;
  /** Part paid by gift card; Stripe charges only the rest. */
  giftCardTotal?: unknown;
}

const ORDER_SELECT = {
  id: true,
  number: true,
  customerId: true,
  status: true,
  paymentStatus: true,
  paymentProvider: true,
  paymentIntentId: true,
  grandTotal: true,
  giftCardTotal: true,
  guestEmail: true,
  guestName: true,
  customer: { select: { email: true, name: true } },
} as const;

type EffectAfterCommit = () => Promise<unknown>;

const describe = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Card payments for store orders through Stripe PaymentIntents (the app uses
 * the Stripe React Native Payment Sheet). Orders paid this way have
 * `paymentProvider: 'stripe'`; offline methods (cash on delivery, bank
 * transfer…) never touch Stripe.
 *
 * - Checkout calls `startPayment` after the order commits.
 * - The webhook (`handleEvent`) is the only thing that marks an order PAID or
 *   FAILED. Each event is applied once (PaymentWebhookEvent) and every state
 *   change is conditional, so redeliveries and races are harmless.
 * - Staff refunds and cancellations of paid orders refund the card first
 *   (`refundPaidOrder`, `settleCancellation`).
 */
@Injectable()
export class OrderPaymentsService {
  private readonly logger = new Logger(OrderPaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: StripeGateway,
    private readonly config: ConfigService,
    @Optional() private readonly notifier?: CustomerNotifierService,
    @Optional() private readonly staff?: StaffNotifierService,
  ) {}

  /** Whether online (Stripe) payment methods are offered. */
  get onlineEnabled() {
    return this.gateway.enabled;
  }

  /** Stripe publishable key for the app's initStripe(). */
  get publishableKey() {
    return this.gateway.publishableKey;
  }

  /** Minutes an online order may stay unpaid before it is cancelled; 0 = never. */
  get unpaidTimeoutMinutes() {
    const raw = this.config.get<string>('STRIPE_UNPAID_ORDER_TIMEOUT_MINUTES');
    const value = raw === undefined || raw === '' ? 30 : Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : 30;
  }

  /** When a new online order must be paid by (null: never cancelled automatically). */
  paymentDueAt(now = new Date()) {
    const minutes = this.unpaidTimeoutMinutes;
    return minutes > 0 ? new Date(now.getTime() + minutes * 60_000) : null;
  }

  /**
   * Payment Sheet parameters for an online order: reuses the order's current
   * PaymentIntent while it can still be paid, otherwise creates a new one.
   * Offline orders return null.
   */
  async startPayment(orderId: string): Promise<PaymentSheetParams | null> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: ORDER_SELECT,
    });
    if (!order || !isOnlineProvider(order.paymentProvider)) return null;
    if (!canPayOnline(order)) {
      throw new ConflictException(err('payment.notPayable'));
    }
    if (!this.gateway.enabled) {
      throw new ServiceUnavailableException(err('payment.unavailable'));
    }

    const amount = toMinorUnits(
      toNumber(order.grandTotal) - toNumber(order.giftCardTotal),
    );
    const currency = (await this.currency()).toLowerCase();
    const email = order.customer?.email ?? order.guestEmail ?? '';
    const stripeCustomer = order.customerId
      ? await this.stripeCustomerFor(order.customerId)
      : undefined;

    try {
      let intent: StripePaymentIntent | null = null;
      if (order.paymentIntentId) {
        const existing = await this.gateway.retrievePaymentIntent(
          order.paymentIntentId,
        );
        if (existing.status === 'succeeded') {
          // Paid, but the webhook hasn't arrived yet: record it now.
          await this.applyEvent({
            id: `sync:${existing.id}`,
            type: 'payment_intent.succeeded',
            intent: existing,
          });
          throw new ConflictException(err('payment.notPayable'));
        }
        if (existing.status === 'processing') {
          throw new ConflictException(err('payment.notPayable'));
        }
        if (
          REUSABLE_INTENT.has(existing.status) &&
          existing.amount === amount &&
          existing.currency === currency
        ) {
          intent = existing;
        } else if (existing.status !== 'canceled') {
          await this.gateway.cancelPaymentIntent(existing.id).catch(() => null);
        }
      }
      if (!intent) {
        intent = await this.gateway.createPaymentIntent(
          {
            amount,
            currency,
            orderId: order.id,
            orderNumber: order.number,
            email,
            customer: stripeCustomer,
          },
          // A retried request for the same attempt gets the same intent back.
          `order:${order.id}:after:${order.paymentIntentId ?? 'none'}`,
        );
        await this.prisma.order.updateMany({
          where: { id: order.id, paymentStatus: { in: ['PENDING', 'FAILED'] } },
          data: { paymentIntentId: intent.id },
        });
      }
      if (!intent.client_secret) {
        throw new Error(`PaymentIntent ${intent.id} has no client secret.`);
      }

      const params: PaymentSheetParams = {
        provider: 'stripe',
        paymentIntentId: intent.id,
        clientSecret: intent.client_secret,
        publishableKey: this.gateway.publishableKey,
      };
      if (stripeCustomer) {
        try {
          const key = await this.gateway.createEphemeralKey(stripeCustomer);
          if (key.secret) {
            params.customerId = stripeCustomer;
            params.ephemeralKey = key.secret;
          }
        } catch (error) {
          // Paying still works, only without saved cards.
          this.logger.warn(`Ephemeral key failed: ${describe(error)}`);
        }
      }
      return params;
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      this.logger.error(
        `Stripe payment for order ${order.number} failed: ${describe(error)}`,
      );
      throw new ServiceUnavailableException(err('payment.unavailable'));
    }
  }

  /**
   * Applies a verified Stripe webhook event once. Unknown event types are
   * acknowledged and ignored.
   */
  async handleEvent(event: StripeEvent) {
    if (event.type.startsWith('charge.dispute.')) {
      return this.applyDispute(event);
    }
    if (
      event.type !== 'payment_intent.succeeded' &&
      event.type !== 'payment_intent.payment_failed'
    ) {
      return { received: true, ignored: true };
    }
    const applied = await this.applyEvent({
      id: event.id,
      type: event.type,
      intent: event.data.object,
    });
    return { received: true, duplicate: !applied };
  }

  /** A cardholder disputed a payment: flag the order and alert managers. */
  private async applyDispute(event: StripeEvent) {
    const dispute = event.data.object as {
      status: string;
      payment_intent: string | { id: string } | null;
    };
    const intentId =
      typeof dispute.payment_intent === 'string'
        ? dispute.payment_intent
        : dispute.payment_intent?.id;
    const order = intentId
      ? await this.prisma.order.findUnique({
          where: { paymentIntentId: intentId },
          select: { id: true, number: true, disputedAt: true },
        })
      : null;
    if (!order) return { received: true, ignored: true };
    const known = await this.prisma.paymentWebhookEvent.findUnique({
      where: { id: event.id },
    });
    if (known) return { received: true, duplicate: true };
    await this.prisma.$transaction([
      this.prisma.paymentWebhookEvent.create({
        data: { id: event.id, provider: STRIPE_PROVIDER, type: event.type },
      }),
      this.prisma.order.update({
        where: { id: order.id },
        data: {
          disputeStatus: dispute.status,
          disputedAt: order.disputedAt ?? new Date(),
          timeline: {
            create: {
              status: 'DISPUTE',
              note: `Card payment dispute: ${dispute.status.replace(/_/g, ' ')}.`,
            },
          },
        },
      }),
    ]);
    if (event.type === 'charge.dispute.created') {
      await this.staff?.notify({
        text: { key: 'paymentDispute', params: { number: order.number } },
        module: 'orders',
        targetId: order.id,
        audience: { module: 'orders', action: 'approve' },
      });
    }
    return { received: true, duplicate: false };
  }

  /**
   * Refunds the card of a Stripe-paid order (staff refund). Call before the
   * order is marked refunded: if Stripe refuses, nothing changes. The
   * idempotency key makes a retry after a later failure return the same refund.
   */
  async refundPaidOrder(
    order: PaymentOrder,
  ): Promise<{ refundId: string } | null> {
    if (
      !isOnlineProvider(order.paymentProvider) ||
      !['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus) ||
      !order.paymentIntentId
    ) {
      return null;
    }
    try {
      const refund = await this.gateway.refund(
        order.paymentIntentId,
        `refund:${order.id}`,
      );
      this.logger.log(`Refunded order ${order.number}: ${refund.id}`);
      return { refundId: refund.id };
    } catch (error) {
      this.logger.error(
        `Stripe refund for order ${order.number} failed: ${describe(error)}`,
      );
      throw new BadGatewayException(err('payment.refundFailed'));
    }
  }

  /**
   * Before an online order is cancelled: refunds it if it was paid, or
   * cancels its open PaymentIntent so it can no longer be paid. Returns
   * 'refunded' when the caller must set paymentStatus REFUNDED.
   */
  async settleCancellation(
    order: PaymentOrder,
  ): Promise<{ refunded: boolean; refundId?: string }> {
    if (!isOnlineProvider(order.paymentProvider) || !order.paymentIntentId) {
      return { refunded: false };
    }
    if (['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)) {
      const refund = await this.refundPaidOrder(order);
      return { refunded: true, refundId: refund?.refundId };
    }
    if (order.paymentStatus === 'REFUNDED' || !this.gateway.enabled) {
      return { refunded: false };
    }
    try {
      await this.gateway.cancelPaymentIntent(order.paymentIntentId);
      return { refunded: false };
    } catch (error) {
      // Cancelling fails when the customer paid a moment ago: refund that.
      const intent = await this.gateway
        .retrievePaymentIntent(order.paymentIntentId)
        .catch(() => null);
      if (intent?.status === 'succeeded') {
        const refund = await this.refundPaidOrder({
          ...order,
          paymentStatus: 'PAID',
        });
        return { refunded: true, refundId: refund?.refundId };
      }
      this.logger.warn(
        `Could not cancel PaymentIntent of ${order.number}: ${describe(error)}`,
      );
      return { refunded: false };
    }
  }

  /**
   * Records the event and applies it in one transaction, then runs the
   * notifications. Returns false when the event was already applied.
   */
  async applyEvent(input: {
    id: string;
    type: 'payment_intent.succeeded' | 'payment_intent.payment_failed';
    intent: StripePaymentIntent;
  }): Promise<boolean> {
    const known = await this.prisma.paymentWebhookEvent.findUnique({
      where: { id: input.id },
      select: { id: true },
    });
    if (known) return false;

    let effects: EffectAfterCommit[] = [];
    try {
      effects = await this.prisma.$transaction(async (tx) => {
        await tx.paymentWebhookEvent.create({
          data: { id: input.id, provider: STRIPE_PROVIDER, type: input.type },
        });
        return input.type === 'payment_intent.succeeded'
          ? this.applySucceeded(tx, input.intent)
          : this.applyFailed(tx, input.intent);
      });
    } catch (error) {
      // The same event delivered twice at once: the other delivery applied it.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        (await this.prisma.paymentWebhookEvent.findUnique({
          where: { id: input.id },
          select: { id: true },
        }))
      ) {
        return false;
      }
      throw error;
    }
    for (const effect of effects) {
      await effect().catch((error: unknown) =>
        this.logger.warn(`Payment follow-up failed: ${describe(error)}`),
      );
    }
    return true;
  }

  private async findOrderForIntent(
    tx: Prisma.TransactionClient,
    intent: StripePaymentIntent,
  ) {
    const orderId = intent.metadata?.orderId;
    const byId = orderId
      ? await tx.order.findUnique({
          where: { id: orderId },
          select: ORDER_SELECT,
        })
      : null;
    if (byId) return byId;
    return tx.order.findUnique({
      where: { paymentIntentId: intent.id },
      select: ORDER_SELECT,
    });
  }

  private async applySucceeded(
    tx: Prisma.TransactionClient,
    intent: StripePaymentIntent,
  ): Promise<EffectAfterCommit[]> {
    const order = await this.findOrderForIntent(tx, intent);
    if (!order) {
      this.logger.warn(`Payment ${intent.id} matches no order; ignored.`);
      return [];
    }
    const amount = (intent.amount_received || intent.amount) / 100;
    const refundStray = (note: string): EffectAfterCommit[] => [
      async () => {
        const refund = await this.gateway.refund(
          intent.id,
          `refund:${intent.id}`,
        );
        this.logger.warn(`${note} Refunded ${intent.id} (${refund.id}).`);
      },
    ];

    if (
      ['PAID', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)
    ) {
      // Already settled. A second, different intent means the customer paid twice.
      return order.paymentIntentId && order.paymentIntentId !== intent.id
        ? refundStray(`Order ${order.number} was paid twice.`)
        : [];
    }

    if (order.status === 'CANCELLED' || order.status === 'REFUNDED') {
      // Paid after it was cancelled (e.g. unpaid timeout raced the payment).
      await tx.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: 'REFUNDED',
          paymentIntentId: intent.id,
          timeline: {
            create: {
              status: 'REFUNDED',
              note: 'Payment arrived after the order was cancelled and was refunded automatically.',
              metadata: {
                provider: STRIPE_PROVIDER,
                paymentIntentId: intent.id,
                amount,
              },
            },
          },
        },
      });
      return refundStray(`Order ${order.number} was paid after cancellation.`);
    }

    const updated = await tx.order.updateMany({
      where: { id: order.id, paymentStatus: { in: ['PENDING', 'FAILED'] } },
      data: {
        paymentStatus: 'PAID',
        paidAt: new Date(),
        paymentIntentId: intent.id,
        paymentFailureReason: null,
        paymentDueAt: null,
      },
    });
    if (updated.count === 0) return [];
    await tx.orderTimelineEvent.create({
      data: {
        orderId: order.id,
        status: 'PAID',
        note: 'Card payment received.',
        metadata: {
          provider: STRIPE_PROVIDER,
          paymentIntentId: intent.id,
          amount,
        },
      },
    });

    const customerId = order.customerId;
    return customerId && this.notifier
      ? [
          () =>
            this.notifier!.notify(customerId, {
              text: {
                key: 'paymentReceived',
                params: { number: order.number },
              },
              module: 'orders',
              targetId: order.id,
              data: { orderId: order.id, paymentStatus: 'paid' },
            }),
        ]
      : [];
  }

  private async applyFailed(
    tx: Prisma.TransactionClient,
    intent: StripePaymentIntent,
  ): Promise<EffectAfterCommit[]> {
    const order = await this.findOrderForIntent(tx, intent);
    // Failures of an intent the order no longer uses don't matter.
    if (!order || order.paymentIntentId !== intent.id) return [];
    const error = intent.last_payment_error;
    const reason =
      error?.message ||
      error?.decline_code ||
      error?.code ||
      'Payment declined.';
    const updated = await tx.order.updateMany({
      where: { id: order.id, paymentStatus: 'PENDING', status: 'PENDING' },
      data: { paymentStatus: 'FAILED', paymentFailureReason: reason },
    });
    if (updated.count === 0) {
      // Failed again after an earlier failure: keep the latest reason, alert once.
      await tx.order.updateMany({
        where: { id: order.id, paymentStatus: 'FAILED' },
        data: { paymentFailureReason: reason },
      });
      return [];
    }
    await tx.orderTimelineEvent.create({
      data: {
        orderId: order.id,
        status: 'PAYMENT_FAILED',
        note: `Card payment failed: ${reason}`,
        metadata: { provider: STRIPE_PROVIDER, paymentIntentId: intent.id },
      },
    });

    const amount = `${(intent.amount / 100).toFixed(2)} ${intent.currency.toUpperCase()}`;
    return this.staff
      ? [
          () =>
            this.staff!.notify({
              text: {
                key: 'paymentFailed',
                params: { number: order.number, amount, reason },
              },
              module: 'orders',
              targetId: order.id,
              audience: { module: 'orders', action: 'update' },
              data: { paymentFailed: true },
            }),
        ]
      : [];
  }

  /** The customer's Stripe Customer, created on first use. Best-effort. */
  private async stripeCustomerFor(customerId: string) {
    try {
      const customer = await this.prisma.customer.findUnique({
        where: { id: customerId },
        select: { id: true, email: true, name: true, stripeCustomerId: true },
      });
      if (!customer) return undefined;
      if (customer.stripeCustomerId) return customer.stripeCustomerId;
      const created = await this.gateway.createCustomer(
        { email: customer.email, name: customer.name, customerId: customer.id },
        `customer:${customer.id}`,
      );
      await this.prisma.customer.updateMany({
        where: { id: customer.id, stripeCustomerId: null },
        data: { stripeCustomerId: created.id },
      });
      return created.id;
    } catch (error) {
      this.logger.warn(
        `Stripe customer for ${customerId} failed: ${describe(error)}`,
      );
      return undefined;
    }
  }

  private async currency() {
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
      select: { currency: true },
    });
    return settings?.currency ?? 'EUR';
  }
}
