import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { releaseReservation } from '../orders/order-cancellation';
import { queueOrderEmail } from '../orders/order-mail-queue';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerNotifierService } from '../push/customer-notifier.service';
import {
  OrderPaymentsService,
  STRIPE_PROVIDER,
} from './order-payments.service';
import { StripeGateway } from './stripe.gateway';

const SWEEP_INTERVAL_MS = 60_000;
const BATCH = 50;

type OverdueOrder = Prisma.OrderGetPayload<{
  include: {
    items: true;
    timeline: true;
    customer: { select: { email: true } };
  };
}>;

/**
 * Cancels online-payment orders that are still unpaid when their
 * `paymentDueAt` passes (STRIPE_UNPAID_ORDER_TIMEOUT_MINUTES after checkout,
 * default 30). Their PaymentIntent is cancelled first, so the customer can't
 * pay a cancelled order; then the stock and coupon use are released and the
 * customer is notified. Safe to run on several instances: each order is
 * claimed with a conditional update.
 */
@Injectable()
export class UnpaidOrdersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(UnpaidOrdersService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<unknown>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: StripeGateway,
    private readonly payments: OrderPaymentsService,
    @Optional() private readonly notifier?: CustomerNotifierService,
  ) {}

  onModuleInit() {
    // Booted without a database (OpenAPI generation, contract tests).
    if (process.env.SKIP_PRISMA_CONNECT === 'true') return;
    if (!this.gateway.enabled || this.payments.unpaidTimeoutMinutes === 0)
      return;
    this.timer = setInterval(() => this.tick(), SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  private tick() {
    if (this.running) return;
    this.running = this.sweep()
      .catch((error: unknown) =>
        this.logger.error(
          `Unpaid order sweep failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
      )
      .finally(() => (this.running = undefined));
  }

  /** Cancels overdue unpaid online orders; returns how many were cancelled. */
  async sweep(now = new Date()) {
    const overdue = await this.prisma.order.findMany({
      where: {
        paymentProvider: STRIPE_PROVIDER,
        status: 'PENDING',
        paymentStatus: { in: ['PENDING', 'FAILED'] },
        paymentDueAt: { lt: now },
      },
      orderBy: { paymentDueAt: 'asc' },
      take: BATCH,
      include: {
        items: true,
        timeline: true,
        customer: { select: { email: true } },
      },
    });
    let cancelled = 0;
    for (const order of overdue) {
      if (await this.expire(order)) cancelled++;
    }
    return cancelled;
  }

  private async expire(order: OverdueOrder) {
    if (order.paymentIntentId) {
      try {
        await this.gateway.cancelPaymentIntent(order.paymentIntentId);
      } catch {
        // Cancelling fails when the intent already succeeded or is processing.
        const intent = await this.gateway
          .retrievePaymentIntent(order.paymentIntentId)
          .catch(() => null);
        if (intent?.status === 'succeeded') {
          await this.payments.applyEvent({
            id: `sync:${intent.id}`,
            type: 'payment_intent.succeeded',
            intent,
          });
          return false;
        }
        if (intent?.status === 'processing') return false; // decide next sweep
        if (intent && intent.status !== 'canceled') {
          this.logger.warn(
            `PaymentIntent of ${order.number} is ${intent.status}; not cancelling yet.`,
          );
          return false;
        }
      }
    }

    const minutes = this.payments.unpaidTimeoutMinutes;
    const done = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: {
          id: order.id,
          status: 'PENDING',
          paymentStatus: { in: ['PENDING', 'FAILED'] },
        },
        data: { status: 'CANCELLED', paymentDueAt: null },
      });
      if (claimed.count === 0) return false;
      await releaseReservation(tx, order, 'order-unpaid');
      await queueOrderEmail(tx, order, 'order-cancelled');
      await tx.orderTimelineEvent.create({
        data: {
          orderId: order.id,
          status: 'CANCELLED',
          note: `Cancelled automatically: not paid within ${minutes} minutes.`,
          metadata: { source: 'payment-timeout' },
        },
      });
      return true;
    });
    if (!done) return false;
    this.logger.log(`Cancelled unpaid order ${order.number}.`);
    if (order.customerId && this.notifier) {
      await this.notifier
        .notify(order.customerId, {
          text: { key: 'orderCancelled', params: { number: order.number } },
          module: 'orders',
          targetId: order.id,
          data: { orderId: order.id, status: 'cancelled' },
        })
        .catch(() => undefined);
    }
    return true;
  }
}
