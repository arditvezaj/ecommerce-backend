import { createHash, randomInt } from 'crypto';
import type { Prisma } from '@prisma/client';
import { toNumber } from '../common/utils/number';

type Tx = Prisma.TransactionClient;

// Without 0/O and 1/I/L, which are easily confused when typed.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** "GIFT-XXXX-XXXX-XXXX-XXXX": about 79 random bits. */
export const generateGiftCardCode = () =>
  [
    'GIFT',
    ...Array.from({ length: 4 }, () =>
      Array.from(
        { length: 4 },
        () => ALPHABET[randomInt(ALPHABET.length)],
      ).join(''),
    ),
  ].join('-');

export const hashGiftCardCode = (code: string) =>
  createHash('sha256')
    .update(code.toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .digest('hex');

/** Takes `amount` off a card; false when its balance no longer covers it. */
export async function spendGiftCard(
  tx: Tx,
  giftCardId: string,
  amount: number,
  orderId: string,
) {
  const claimed = await tx.giftCard.updateMany({
    where: { id: giftCardId, active: true, balance: { gte: amount } },
    data: { balance: { decrement: amount } },
  });
  if (!claimed.count) return false;
  await tx.giftCardTransaction.create({
    data: { giftCardId, orderId, amount: -amount, note: 'Order' },
  });
  return true;
}

export async function creditGiftCard(
  tx: Tx,
  giftCardId: string,
  amount: number,
  orderId: string,
  note: string,
) {
  if (amount <= 0) return;
  await tx.giftCard.update({
    where: { id: giftCardId },
    data: { balance: { increment: amount } },
  });
  await tx.giftCardTransaction.create({
    data: { giftCardId, orderId, amount, note },
  });
}

/** What an order still holds of its gift card: spent minus already given back. */
export async function giftCardHeld(
  tx: Tx,
  giftCardId: string,
  orderId: string,
) {
  const sum = await tx.giftCardTransaction.aggregate({
    where: { giftCardId, orderId },
    _sum: { amount: true },
  });
  return Math.max(0, -toNumber(sum._sum.amount));
}
