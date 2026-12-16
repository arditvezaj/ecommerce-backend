/** Path of the authenticated invoice download for an order. */
export const invoicePath = (orderId: string) =>
  `/store/orders/${orderId}/invoice`;

export interface InvoiceRef {
  number: string;
  issuedAt: string;
  url: string;
}

/** The `invoice` field of a store Order: null until an invoice is issued. */
export const presentInvoiceRef = (
  orderId: string,
  invoice: { number: string; issuedAt: Date | string } | null | undefined,
): InvoiceRef | null =>
  invoice
    ? {
        number: invoice.number,
        issuedAt: new Date(invoice.issuedAt).toISOString(),
        url: invoicePath(orderId),
      }
    : null;
