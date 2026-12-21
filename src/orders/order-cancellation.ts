import type { Prisma } from '@prisma/client';
import { applyStockDelta } from '../inventory/stock-ledger';
import { hasReservedStock } from './order-stock';

/** Orders a customer may still cancel themselves (mirrors canCustomerCancel). */
export const CUSTOMER_CANCELLABLE: Prisma.OrderWhereInput = {
  OR: [
    { status: 'PENDING' },
    { status: 'PROCESSING', paymentStatus: { not: 'PAID' } },
  ],
};

export interface ReservedOrder {
  number: string;
  couponCode: string | null;
  items: Array<{
    productId: string | null;
    variantId: string | null;
    quantity: number;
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
  if (!hasReservedStock(order)) return false;
  for (const item of order.items) {
    if (!item.productId) continue;
    await applyStockDelta(tx, {
      productId: item.productId,
      variantId: item.variantId,
      delta: item.quantity,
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
