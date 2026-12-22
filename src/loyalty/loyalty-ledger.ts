import type { Prisma } from '@prisma/client';
import { toNumber } from '../common/utils/number';

type Tx = Prisma.TransactionClient;

interface Entry {
  customerId: string;
  orderId?: string;
  type: 'earn' | 'redeem' | 'return' | 'reverse' | 'referral' | 'adjust';
  points: number;
  note?: string;
  /** Repeating an entry with the same key does nothing. */
  key: string;
}

/** Writes one ledger entry and moves the balance with it; false when already done. */
export async function addPoints(tx: Tx, entry: Entry) {
  if (entry.points === 0) return false;
  const created = await tx.loyaltyTransaction.createMany({
    data: [entry],
    skipDuplicates: true,
  });
  if (!created.count) return false;
  await tx.customer.update({
    where: { id: entry.customerId },
    data: { loyaltyPoints: { increment: entry.points } },
  });
  return true;
}

/**
 * Points for a delivered and paid order, and the referral reward on a
 * referred customer's first one. Call it whenever an order becomes delivered
 * or paid; it does nothing until both are true, and never awards twice.
 */
export async function awardOrderPoints(tx: Tx, orderId: string) {
  const awarded: Array<{ customerId: string; points: number }> = [];
  const settings = await tx.appSettings.findUnique({
    where: { singleton: true },
  });
  if (!settings?.loyaltyEnabled) return awarded;
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { customer: { select: { id: true, referredById: true } } },
  });
  if (
    !order?.customer ||
    order.status !== 'DELIVERED' ||
    !['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)
  )
    return awarded;

  const goods = toNumber(order.subtotal) - toNumber(order.discountTotal);
  const total = toNumber(order.grandTotal);
  const kept = total > 0 ? 1 - toNumber(order.refundedTotal) / total : 1;
  const points = Math.floor(goods * kept * settings.loyaltyPointsPerUnit);
  const give = async (entry: Entry) => {
    if (await addPoints(tx, entry))
      awarded.push({ customerId: entry.customerId, points: entry.points });
  };
  if (points > 0) {
    await give({
      customerId: order.customer.id,
      orderId,
      type: 'earn',
      points,
      note: order.number,
      key: `earn:${orderId}`,
    });
  }
  const referrer = order.customer.referredById;
  if (referrer && settings.referralPoints > 0) {
    await give({
      customerId: order.customer.id,
      orderId,
      type: 'referral',
      points: settings.referralPoints,
      key: `referred:${order.customer.id}`,
    });
    const active = await tx.customer.count({
      where: { id: referrer, status: 'ACTIVE' },
    });
    if (active) {
      await give({
        customerId: referrer,
        type: 'referral',
        points: settings.referralPoints,
        key: `referrer:${order.customer.id}`,
      });
    }
  }
  return awarded;
}

/** Takes back earned points in proportion to what was refunded (never below zero). */
export async function reverseEarnedPoints(
  tx: Tx,
  order: { id: string; customerId: string | null; grandTotal: unknown },
  refundedTotal: number,
  refundId: string,
) {
  if (!order.customerId) return;
  const entries = await tx.loyaltyTransaction.findMany({
    where: { orderId: order.id, type: { in: ['earn', 'reverse'] } },
  });
  const earned = entries.find((entry) => entry.type === 'earn')?.points ?? 0;
  if (!earned) return;
  const reversed = -entries
    .filter((entry) => entry.type === 'reverse')
    .reduce((sum, entry) => sum + entry.points, 0);
  const share = Math.min(1, refundedTotal / (toNumber(order.grandTotal) || 1));
  const customer = await tx.customer.findUniqueOrThrow({
    where: { id: order.customerId },
    select: { loyaltyPoints: true },
  });
  const take = Math.min(
    Math.floor(earned * share) - reversed,
    Math.max(0, customer.loyaltyPoints),
  );
  if (take > 0) {
    await addPoints(tx, {
      customerId: order.customerId,
      orderId: order.id,
      type: 'reverse',
      points: -take,
      key: `reverse:${refundId}`,
    });
  }
}

/** Gives back the points an order was paid with (cancelled or fully refunded). */
export async function returnUsedPoints(
  tx: Tx,
  order: { id: string; customerId: string | null; loyaltyPointsUsed?: number },
) {
  if (!order.customerId || !order.loyaltyPointsUsed) return;
  await addPoints(tx, {
    customerId: order.customerId,
    orderId: order.id,
    type: 'return',
    points: order.loyaltyPointsUsed,
    key: `return:${order.id}`,
  });
}
