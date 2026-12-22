import type { Prisma } from '@prisma/client';
import { applyStockDelta } from '../inventory/stock-ledger';
import { toNumber } from '../common/utils/number';
import { releaseOrderCredits } from './order-credits';
import { hasReservedStock } from './order-stock';

/**
 * Paid (partly) in cash or by bank: staff must hand that money back, so such
 * orders are refunded, not cancelled. Gift card balance returns by itself.
 */
export const paidOffline = (order: {
  paymentStatus: string;
  paymentProvider?: string | null;
  grandTotal?: unknown;
  giftCardTotal?: unknown;
}) =>
  ['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus) &&
  !order.paymentProvider &&
  toNumber(order.grandTotal) > toNumber(order.giftCardTotal);

/** Orders a customer may still cancel themselves (mirrors canCustomerCancel). */
export const CUSTOMER_CANCELLABLE: Prisma.OrderWhereInput = {
  OR: [
    { status: 'PENDING' },
    { status: 'PROCESSING', paymentStatus: { not: 'PAID' } },
  ],
};

export interface ReservedOrder {
  id: string;
  customerId: string | null;
  giftCardId?: string | null;
  loyaltyPointsUsed?: number;
  number: string;
  couponCode: string | null;
  items: Array<{
    productId: string | null;
    variantId: string | null;
    quantity: number;
    restockedQuantity?: number;
  }>;
  timeline?: Array<{ metadata?: unknown }>;
}

/**
 * Gives back what placing the order took: its items to stock and its coupon
 * use. Only for orders whose checkout reserved them (see hasReservedStock),
 * so manual or seeded orders never inflate inventory. Run it in the same
 * transaction that moves the order to CANCELLED, after claiming the order.
 */
export async function releaseReservation(
  tx: Prisma.TransactionClient,
  order: ReservedOrder,
  reason = 'order-cancelled',
) {
  await releaseOrderCredits(tx, order);
  if (!hasReservedStock(order)) return false;
  for (const item of order.items) {
    const quantity = item.quantity - (item.restockedQuantity ?? 0);
    if (!item.productId || quantity <= 0) continue;
    await applyStockDelta(tx, {
      productId: item.productId,
      variantId: item.variantId,
      delta: quantity,
      type: 'RETURN',
      reason,
      note: order.number,
    });
  }
  if (order.couponCode) {
    await tx.coupon.updateMany({
      where: { code: order.couponCode, usageCount: { gt: 0 } },
      data: { usageCount: { decrement: 1 } },
    });
  }
  return true;
}
