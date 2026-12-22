import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Refund } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { err, invalid } from '../common/i18n/translate';
import { roundMoney, toNumber } from '../common/utils/number';
import { creditGiftCard } from '../gift-cards/gift-card-ledger';
import {
  returnUsedPoints,
  reverseEarnedPoints,
} from '../loyalty/loyalty-ledger';
import { STRIPE_PROVIDER } from '../payments/order-payments.service';
import {
  StripeGateway,
  toMinorUnits,
  type StripeRefund,
} from '../payments/stripe.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerNotifierService } from '../push/customer-notifier.service';
import { nextSequenceValue } from '../store/invoices/invoices.service';
import type {
  CreateRefundDto,
  OrderItemQuantityDto,
} from './dto/order-operations.dto';
import { isPaid, lockOrder, restockLines } from './order-effects';
import { queueOrderEmail } from './order-mail-queue';
import { ORDER_INCLUDE, presentOrder } from './order.presenter';
import { refundableAmount } from './refund-math';

export interface RefundItem {
  orderItemId: string;
  name: string;
  sku: string;
  quantity: number;
  amount: number;
}

interface RefundOptions {
  actorId?: string;
  audit?: AuditLogInput;
  returnRequestId?: string;
  /** Everything that is left, whatever the DTO says. */
  full?: boolean;
  internalNotes?: string;
}

export const presentRefund = (refund: Refund) => ({
  ...refund,
  status: refund.status.toLowerCase(),
  amount: toNumber(refund.amount),
  paymentAmount: toNumber(refund.paymentAmount),
  giftCardAmount: toNumber(refund.giftCardAmount),
});

/**
 * Full and partial refunds of paid orders. The amount is first reserved on
 * the order (so parallel refunds can never exceed what was paid), then the
 * card is refunded through Stripe, then stock, gift card, points and the
 * credit note are booked. If Stripe refuses, the reservation is undone.
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: StripeGateway,
    private readonly audit: AuditLogsService,
    private readonly notifier: CustomerNotifierService,
  ) {}

  async list(orderId: string) {
    const rows = await this.prisma.refund.findMany({
      where: { orderId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(presentRefund);
  }

  async create(orderId: string, dto: CreateRefundDto, options: RefundOptions) {
    const refund = await this.prisma.$transaction((tx) =>
      this.reserve(tx, orderId, dto, options),
    );

    let providerRefundId: string | undefined;
    if (refund.provider === STRIPE_PROVIDER && toNumber(refund.paymentAmount)) {
      try {
        const result = await this.gateway.refund(
          refund.paymentIntentId,
          `refund-row:${refund.id}`,
          toMinorUnits(toNumber(refund.paymentAmount)),
        );
        providerRefundId = result.id;
      } catch (error) {
        this.logger.error(
          `Stripe refund ${refund.id} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        await this.undo(refund.id);
        throw new BadGatewayException(err('payment.refundFailed'));
      }
    }
    return this.complete(refund.id, dto.restock !== false, options, {
      providerRefundId,
    });
  }

  /**
   * A refund made directly in the Stripe dashboard (webhook refund.created).
   * Refunds started here carry our metadata and are ignored.
   */
  async recordExternal(external: StripeRefund) {
    if (external.metadata?.source === 'api') return false;
    const intentId =
      typeof external.payment_intent === 'string'
        ? external.payment_intent
        : external.payment_intent?.id;
    if (!intentId || external.status === 'failed') return false;
    const known = await this.prisma.refund.findUnique({
      where: { providerRefundId: external.id },
    });
    if (known) return false;
    const order = await this.prisma.order.findUnique({
      where: { paymentIntentId: intentId },
    });
    if (!order || !isPaid(order)) return false;
    const refund = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, order.id);
      const current = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
      });
      const left = roundMoney(
        toNumber(current.grandTotal) - toNumber(current.refundedTotal),
      );
      const amount = Math.min(external.amount / 100, left);
      if (amount <= 0) return null;
      await tx.order.update({
        where: { id: order.id },
        data: { refundedTotal: { increment: amount } },
      });
      return tx.refund.create({
        data: {
          orderId: order.id,
          amount,
          paymentAmount: amount,
          provider: STRIPE_PROVIDER,
          providerRefundId: external.id,
          reason: 'Refunded in Stripe',
        },
      });
    });
    if (!refund) return false;
    // Stock is left alone: only staff know whether goods came back.
    await this.complete(refund.id, false, {}, {});
    return true;
  }

  // -------------------------------------------------------------- internals

  private async reserve(
    tx: Prisma.TransactionClient,
    orderId: string,
    dto: CreateRefundDto,
    options: RefundOptions,
  ) {
    await lockOrder(tx, orderId);
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true, refunds: true },
    });
    if (!order) throw new NotFoundException(err('order.notFound'));
    if (!isPaid(order)) throw new ConflictException(err('refund.notPaid'));

    const requested: OrderItemQuantityDto[] = options.full
      ? order.items
          .filter((item) => item.quantity > item.refundedQuantity)
          .map((item) => ({
            orderItemId: item.id,
            quantity: item.quantity - item.refundedQuantity,
          }))
      : mergeQuantities(dto.items ?? []);
    const items: RefundItem[] = requested.map(({ orderItemId, quantity }) => {
      const item = order.items.find((row) => row.id === orderItemId);
      if (!item) throw new BadRequestException(err('order.itemNotFound'));
      const left = item.quantity - item.refundedQuantity;
      if (quantity > left) {
        throw new BadRequestException(
          err('refund.tooManyItems', { name: item.name, count: left }),
        );
      }
      return {
        orderItemId,
        name: item.name,
        sku: item.sku,
        quantity,
        amount: refundableAmount(item, quantity, order),
      };
    });

    const remaining = roundMoney(
      toNumber(order.grandTotal) - toNumber(order.refundedTotal),
    );
    const calculated = roundMoney(
      items.reduce((sum, item) => sum + item.amount, 0) +
        (dto.includeShipping ? toNumber(order.shippingTotal) : 0),
    );
    let amount = options.full ? remaining : (dto.amount ?? calculated);
    if (amount <= 0) {
      if (!options.full)
        throw new BadRequestException(invalid([err('refund.nothing').message]));
    }
    // Per-line rounding may exceed what is left by a few cents.
    if (dto.amount === undefined && amount - remaining <= 0.05)
      amount = Math.min(amount, remaining);
    if (amount > remaining) {
      throw new BadRequestException(
        err('refund.tooMuch', { amount: remaining.toFixed(2) }),
      );
    }

    // Money goes back first; the rest returns to the gift card.
    const moneyRefunded = order.refunds
      .filter((refund) => refund.status !== 'FAILED')
      .reduce((sum, refund) => sum + toNumber(refund.paymentAmount), 0);
    const moneyLeft = Math.max(
      0,
      roundMoney(
        toNumber(order.grandTotal) -
          toNumber(order.giftCardTotal) -
          moneyRefunded,
      ),
    );
    const paymentAmount = Math.min(amount, moneyLeft);
    const giftCardAmount = roundMoney(amount - paymentAmount);
    const online =
      order.paymentProvider === STRIPE_PROVIDER &&
      Boolean(order.paymentIntentId);

    await tx.order.update({
      where: { id: orderId },
      data: { refundedTotal: { increment: amount } },
    });
    for (const item of items) {
      await tx.orderItem.update({
        where: { id: item.orderItemId },
        data: { refundedQuantity: { increment: item.quantity } },
      });
    }
    const refund = await tx.refund.create({
      data: {
        orderId,
        returnRequestId: options.returnRequestId,
        amount,
        paymentAmount,
        giftCardAmount,
        provider: online ? STRIPE_PROVIDER : 'offline',
        reason: dto.reason,
        items: items as unknown as Prisma.InputJsonValue,
        createdById: options.actorId,
      },
    });
    return { ...refund, paymentIntentId: order.paymentIntentId ?? '' };
  }

  /** Stripe refused: nothing was refunded, so the reservation is released. */
  private async undo(refundId: string) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.refund.updateMany({
        where: { id: refundId, status: 'PENDING' },
        data: { status: 'FAILED', completedAt: new Date() },
      });
      if (!claimed.count) return;
      const refund = await tx.refund.findUniqueOrThrow({
        where: { id: refundId },
      });
      await tx.order.update({
        where: { id: refund.orderId },
        data: { refundedTotal: { decrement: refund.amount } },
      });
      for (const item of refund.items as unknown as RefundItem[]) {
        await tx.orderItem.update({
          where: { id: item.orderItemId },
          data: { refundedQuantity: { decrement: item.quantity } },
        });
      }
    });
  }

  private async complete(
    refundId: string,
    restock: boolean,
    options: RefundOptions,
    result: { providerRefundId?: string },
  ) {
    const { order, refund, full } = await this.prisma.$transaction(
      async (tx) => {
        const pending = await tx.refund.findUniqueOrThrow({
          where: { id: refundId },
        });
        await lockOrder(tx, pending.orderId);
        const before = await tx.order.findUniqueOrThrow({
          where: { id: pending.orderId },
          include: { items: true, timeline: true, customer: true },
        });
        const refundedTotal = toNumber(before.refundedTotal);
        const isFull = refundedTotal >= toNumber(before.grandTotal) - 0.005;

        const lines = pending.items as unknown as RefundItem[];
        if (restock) {
          await restockLines(
            tx,
            before,
            lines.flatMap((line) => {
              const item = before.items.find((i) => i.id === line.orderItemId);
              // Units already taken back (a received return) are not counted twice.
              const quantity = item
                ? Math.min(
                    line.quantity,
                    item.quantity - item.restockedQuantity,
                  )
                : 0;
              return item ? [{ ...item, quantity }] : [];
            }),
            'order-return',
            options.actorId,
          );
        }
        if (before.giftCardId) {
          await creditGiftCard(
            tx,
            before.giftCardId,
            toNumber(pending.giftCardAmount),
            before.id,
            'Refund',
          );
        }
        await reverseEarnedPoints(tx, before, refundedTotal, refundId);
        if (isFull) await returnUsedPoints(tx, before);

        const sequence = await nextSequenceValue(tx, 'credit-note');
        const done = await tx.refund.update({
          where: { id: refundId },
          data: {
            status: 'SUCCEEDED',
            completedAt: new Date(),
            creditNoteNumber: `CN-${String(sequence).padStart(6, '0')}`,
            ...(result.providerRefundId
              ? { providerRefundId: result.providerRefundId }
              : {}),
          },
        });
        const amount = toNumber(pending.amount).toFixed(2);
        const updated = await tx.order.update({
          where: { id: before.id },
          data: {
            paymentStatus: isFull ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
            ...(isFull && before.status !== 'CANCELLED'
              ? { status: 'REFUNDED' as const }
              : {}),
            // Any refund answers an open request from staff.
            refundRequestedAt: null,
            refundRequestReason: null,
            refundRequestedById: null,
            internalNotes: options.internalNotes,
            timeline: {
              create: {
                status: isFull ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
                note: pending.reason ?? `Refunded ${amount}.`,
                actorId: options.actorId,
                metadata: {
                  refundId,
                  amount,
                  restocked: restock,
                  provider: pending.provider,
                },
              },
            },
          },
          include: ORDER_INCLUDE,
        });
        await queueOrderEmail(
          tx,
          { ...updated, customer: before.customer },
          'order-refunded',
          refundId,
        );
        await this.audit.write(
          {
            ...options.audit,
            action: 'approve',
            module: 'orders',
            targetId: before.id,
            targetLabel: before.number,
            metadata: {
              refundId,
              amount,
              full: isFull,
              reason: pending.reason,
            },
          },
          tx,
        );
        return { order: updated, refund: done, full: isFull };
      },
      { timeout: 15_000 },
    );

    if (order.customerId) {
      const settings = await this.prisma.appSettings.findUnique({
        where: { singleton: true },
        select: { currency: true },
      });
      const amount = `${toNumber(refund.amount).toFixed(2)} ${settings?.currency ?? 'EUR'}`;
      await this.notifier
        .notify(order.customerId, {
          text: full
            ? { key: 'orderRefunded', params: { number: order.number } }
            : {
                key: 'orderPartRefunded',
                params: { number: order.number, amount },
              },
          module: 'orders',
          targetId: order.id,
          data: { orderId: order.id, status: order.status.toLowerCase() },
        })
        .catch((error: unknown) =>
          this.logger.warn(`Refund notification failed: ${String(error)}`),
        );
    }
    return { refund: presentRefund(refund), order: presentOrder(order) };
  }
}

export const mergeQuantities = (items: OrderItemQuantityDto[]) => {
  const merged = new Map<string, number>();
  for (const { orderItemId, quantity } of items)
    merged.set(orderItemId, (merged.get(orderItemId) ?? 0) + quantity);
  return [...merged].map(([orderItemId, quantity]) => ({
    orderItemId,
    quantity,
  }));
};
