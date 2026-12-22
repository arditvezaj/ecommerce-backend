import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { err } from '../common/i18n/translate';
import { applyStockDelta } from '../inventory/stock-ledger';
import { hasReservedStock } from './order-stock';

export const PAID_STATUSES = ['PAID', 'PARTIALLY_REFUNDED'];
export const isPaid = (order: { paymentStatus: string }) =>
  PAID_STATUSES.includes(order.paymentStatus);

/** Row lock: concurrent refunds, shipments and edits of one order run in turn. */
export async function lockOrder(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id}::uuid FOR UPDATE`;
}

/** Orders over the approval threshold stay pending until someone approves them. */
export function assertApproved(order: {
  requiresApproval?: boolean;
  approvedAt?: Date | null;
}) {
  if (order.requiresApproval && !order.approvedAt)
    throw new ConflictException(err('order.approvalRequired'));
}

interface RestockLine {
  id: string;
  productId: string | null;
  variantId: string | null;
  quantity: number;
}

/**
 * Puts order lines back in stock and records it on the line, so the same
 * units are never returned twice. Skips products deleted since, and orders
 * that never took stock (see hasReservedStock).
 */
export async function restockLines(
  tx: Prisma.TransactionClient,
  order: { number: string; timeline?: Array<{ metadata?: unknown }> },
  lines: RestockLine[],
  reason: string,
  actorId?: string | null,
) {
  if (!hasReservedStock(order)) return;
  for (const line of lines) {
    if (!line.productId || line.quantity <= 0) continue;
    const product = await tx.product.findUnique({
      where: { id: line.productId },
      select: { id: true },
    });
    if (!product) continue;
    const variant = line.variantId
      ? await tx.productVariant.findUnique({
          where: { id: line.variantId },
          select: { id: true },
        })
      : null;
    await applyStockDelta(tx, {
      productId: line.productId,
      variantId: variant ? line.variantId : null,
      delta: line.quantity,
      type: 'RETURN',
      reason,
      note: `Order ${order.number}`,
      actorId: actorId ?? null,
    });
    await tx.orderItem.update({
      where: { id: line.id },
      data: { restockedQuantity: { increment: line.quantity } },
    });
  }
}
