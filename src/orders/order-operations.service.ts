import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { notificationColumns } from '../common/i18n/notifications';
import { err, invalid } from '../common/i18n/translate';
import { applyStockDelta } from '../inventory/stock-ledger';
import { awardOrderPoints } from '../loyalty/loyalty-ledger';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { PricingService } from '../store/cart/pricing.service';
import type {
  AssignOrderDto,
  EditOrderDto,
  MarkPaidDto,
} from './dto/order-operations.dto';
import { lockOrder } from './order-effects';
import { hasReservedStock } from './order-stock';
import { ORDER_INCLUDE, presentOrder } from './order.presenter';

/** Staff actions besides status changes: payment, approval, assignment, edits. */
@Injectable()
export class OrderOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly pricing: PricingService,
    private readonly push: PushService,
  ) {}

  /** Records cash or a bank transfer. Card orders are paid only by Stripe. */
  async markPaid(id: string, dto: MarkPaidDto, audit: AuditLogInput) {
    const order = await this.prisma.$transaction(async (tx) => {
      const current = await this.load(tx, id);
      if (current.paymentProvider)
        throw new ConflictException(err('order.paidOnline'));
      const claimed = await tx.order.updateMany({
        where: {
          id,
          paymentStatus: { in: ['PENDING', 'FAILED'] },
          status: { notIn: ['CANCELLED', 'REFUNDED'] },
        },
        data: {
          paymentStatus: 'PAID',
          paidAt: new Date(),
          paymentReference: dto.reference?.trim() || null,
        },
      });
      if (!claimed.count) {
        throw new ConflictException(
          ['CANCELLED', 'REFUNDED'].includes(current.status)
            ? err('order.changedConcurrently')
            : err('order.alreadyPaid'),
        );
      }
      await awardOrderPoints(tx, id);
      return this.finish(tx, id, audit, {
        status: 'PAID',
        note: dto.note ?? dto.reference ?? 'Payment recorded by staff.',
        metadata: { paid: true, reference: dto.reference },
      });
    });
    return presentOrder(order);
  }

  async approve(id: string, note: string | undefined, audit: AuditLogInput) {
    const order = await this.prisma.$transaction(async (tx) => {
      await this.load(tx, id);
      const claimed = await tx.order.updateMany({
        where: { id, requiresApproval: true, approvedAt: null },
        data: { approvedAt: new Date(), approvedById: audit.actorId },
      });
      if (!claimed.count)
        throw new ConflictException(err('order.approvalNotNeeded'));
      return this.finish(
        tx,
        id,
        audit,
        { status: 'APPROVED', note, metadata: { approved: true } },
        'approve',
      );
    });
    return presentOrder(order);
  }

  async assign(id: string, dto: AssignOrderDto, audit: AuditLogInput) {
    if (dto.userId) {
      const user = await this.prisma.user.findFirst({
        where: { id: dto.userId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!user) throw new BadRequestException(err('order.invalidAssignee'));
    }
    const order = await this.prisma.$transaction(async (tx) => {
      await this.load(tx, id);
      await tx.order.update({
        where: { id },
        data: { assignedToId: dto.userId },
      });
      return this.finish(tx, id, audit, {
        metadata: { assignedToId: dto.userId },
      });
    });
    if (dto.userId && dto.userId !== audit.actorId) {
      const text = {
        key: 'orderAssigned' as const,
        params: { number: order.number },
      };
      await this.prisma.notification.create({
        data: {
          userId: dto.userId,
          ...notificationColumns(text),
          module: 'orders',
          targetId: id,
        },
      });
      void this.push.sendToStaff([dto.userId], {
        text,
        data: { scope: 'staff', module: 'orders', targetId: id },
      });
    }
    return presentOrder(order);
  }

  /**
   * Changes lines, address or delivery of an order nobody has paid or packed
   * yet. Old lines go back to stock, new ones are taken, and everything is
   * priced again (keeping the order's coupon).
   */
  async edit(id: string, dto: EditOrderDto, audit: AuditLogInput) {
    const order = await this.prisma.$transaction(
      async (tx) => {
        await lockOrder(tx, id);
        const current = await this.load(tx, id);
        const untouched =
          ['PENDING', 'PROCESSING'].includes(current.status) &&
          current.paymentStatus === 'PENDING' &&
          !current.paymentProvider &&
          !current.giftCardId &&
          !current.loyaltyPointsUsed &&
          current.items.every((item) => item.shippedQuantity === 0);
        if (!untouched) throw new ConflictException(err('order.cannotEdit'));

        const tracked = hasReservedStock(current);
        const move = async (
          line: { productId: string | null; variantId: string | null },
          delta: number,
        ) => {
          if (!tracked || !line.productId) return;
          await applyStockDelta(tx, {
            productId: line.productId,
            variantId: line.variantId,
            delta,
            type: delta > 0 ? 'RETURN' : 'SALE',
            preventNegative: delta < 0,
            reason: 'order-edit',
            note: current.number,
            actorId: audit.actorId,
          });
        };
        // Returned first, so units the order already holds count as available.
        for (const item of current.items) await move(item, item.quantity);

        const address = (dto.shippingAddress ??
          current.shippingAddress) as Record<string, string | undefined>;
        const shippingMethodId =
          dto.shippingMethodId ?? current.shippingMethodId ?? undefined;
        const { items, summary } = await this.pricing.quoteItems(
          dto.items ??
            current.items.flatMap((item) =>
              item.productId
                ? [
                    {
                      productId: item.productId,
                      variantId: item.variantId,
                      quantity: item.quantity,
                    },
                  ]
                : [],
            ),
          {
            couponCode: current.couponCode ?? undefined,
            couponAlreadyUsed: true,
            shippingMethodId,
            destination: { country: address.country, city: address.city },
            forOrder: true,
          },
          tx,
        );
        const issues = items
          .filter((item) => !item.available)
          .map((item) => `${item.name}: ${item.unavailableReason}`);
        if (summary.shippingError) issues.push(summary.shippingError);
        if (issues.length)
          throw new BadRequestException(
            invalid(issues, 'errors.checkoutFailed'),
          );
        for (const item of items) await move(item, -item.quantity);

        await tx.orderItem.deleteMany({ where: { orderId: id } });
        await tx.order.update({
          where: { id },
          data: {
            shippingAddress: address,
            shippingMethodId,
            subtotal: summary.subtotal,
            discountTotal: summary.discountTotal,
            taxTotal: summary.taxTotal,
            shippingTotal: summary.shippingTotal,
            grandTotal: summary.total,
            items: {
              create: items.map((item) => ({
                productId: item.productId,
                variantId: item.variantId,
                name: item.variantName
                  ? `${item.name} (${item.variantName})`
                  : item.name,
                sku: item.sku,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                taxRate: item.taxRate,
                totalPrice: item.lineTotal,
                discountTotal: item.discount ?? 0,
                costPrice: item.costPrice,
              })),
            },
          },
        });
        return this.finish(tx, id, audit, {
          status: 'EDITED',
          note: `Order changed by staff; new total ${summary.total.toFixed(2)}.`,
          metadata: { edited: true, previousTotal: String(current.grandTotal) },
        });
      },
      { timeout: 15_000 },
    );
    return presentOrder(order);
  }

  private async load(tx: Prisma.TransactionClient, id: string) {
    const order = await tx.order.findUnique({
      where: { id },
      include: { items: true, timeline: true },
    });
    if (!order) throw new NotFoundException(err('order.notFound'));
    return order;
  }

  private async finish(
    tx: Prisma.TransactionClient,
    id: string,
    audit: AuditLogInput,
    change: {
      status?: string;
      note?: string;
      metadata: Record<string, unknown>;
    },
    action = 'update',
  ) {
    if (change.status) {
      await tx.orderTimelineEvent.create({
        data: {
          orderId: id,
          status: change.status,
          note: change.note,
          actorId: audit.actorId,
        },
      });
    }
    const order = await tx.order.findUniqueOrThrow({
      where: { id },
      include: ORDER_INCLUDE,
    });
    await this.audit.write(
      {
        ...audit,
        action,
        module: 'orders',
        targetId: id,
        targetLabel: order.number,
        metadata: change.metadata,
      },
      tx,
    );
    return order;
  }
}
