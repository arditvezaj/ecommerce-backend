import type { Prisma } from '@prisma/client';

export type OrderMailKind =
  'order-shipped' | 'order-delivered' | 'order-cancelled' | 'order-refunded';

/**
 * Queues an order email in the caller's transaction; the worker in
 * OrderEmailService sends it. `ref` (a shipment or refund id) allows one
 * email per shipment or refund instead of one per order.
 */
export async function queueOrderEmail(
  tx: Prisma.TransactionClient,
  order: {
    id: string;
    guestEmail?: string | null;
    customer?: { email: string } | null;
  },
  kind: OrderMailKind,
  ref?: string,
) {
  const recipient = order.customer?.email ?? order.guestEmail;
  // Deleted accounts keep their orders but have no real address any more.
  if (!recipient || recipient.endsWith('@deleted.invalid')) return;
  await tx.emailJob.createMany({
    data: [
      { orderId: order.id, kind: ref ? `${kind}:${ref}` : kind, recipient },
    ],
    skipDuplicates: true,
  });
}
