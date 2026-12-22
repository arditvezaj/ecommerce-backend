import type { Prisma } from '@prisma/client';
import { creditGiftCard, giftCardHeld } from '../gift-cards/gift-card-ledger';
import { returnUsedPoints } from '../loyalty/loyalty-ledger';

/**
 * Gives back what a cancelled order used besides money: gift card balance,
 * loyalty points and the customer's coupon use. Safe to call twice.
 */
export async function releaseOrderCredits(
  tx: Prisma.TransactionClient,
  order: {
    id: string;
    customerId: string | null;
    giftCardId?: string | null;
    loyaltyPointsUsed?: number;
    couponCode?: string | null;
  },
) {
  if (order.giftCardId) {
    const held = await giftCardHeld(tx, order.giftCardId, order.id);
    await creditGiftCard(
      tx,
      order.giftCardId,
      held,
      order.id,
      'Order cancelled',
    );
  }
  await returnUsedPoints(tx, order);
  if (order.couponCode)
    await tx.couponRedemption.deleteMany({ where: { orderId: order.id } });
}
