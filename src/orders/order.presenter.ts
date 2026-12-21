import { toNumber } from '../common/utils/number';

/** Prisma include used everywhere an order is presented. Never selects secrets. */
export const ORDER_INCLUDE = {
  customer: { select: { id: true, name: true, email: true, phone: true } },
  items: true,
  invoice: { select: { number: true, issuedAt: true } },
  timeline: { orderBy: { createdAt: 'asc' as const } },
};

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const text = (value: unknown) =>
  typeof value === 'string' ? value : value == null ? '' : String(value);

export const titleCase = (value: string) =>
  value
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');

export const presentAddress = (value: unknown) => {
  const address = asRecord(value);
  return {
    ...address,
    name: text(address.name),
    line1: text(address.line1 ?? address.address1 ?? address.street),
    line2: text(address.line2 ?? address.address2),
    city: text(address.city),
    region: text(address.region ?? address.state),
    postalCode: text(address.postalCode ?? address.zip),
    country: text(address.country),
    phone: text(address.phone),
  };
};

/**
 * Presents an order with both the legacy API fields (`number`, `grandTotal`,
 * `customerName`, ...) and the admin dashboard contract (`orderNumber`,
 * `total`, `customer`, timeline `label`/`description`/`happenedAt`, ...).
 */
export const presentOrder = (input: any) => {
  // The guest's access token hash is a credential: never part of a response.
  const { guestAccessTokenHash: _secret, ...order } = input ?? {};
  const shippingAddress = presentAddress(order.shippingAddress);
  const billingAddress = presentAddress(order.billingAddress);
  const rawAddress = asRecord(order.shippingAddress);
  const customer = order.customer
    ? {
        id: order.customer.id,
        name: order.customer.name,
        email: order.customer.email,
        phone: order.customer.phone ?? undefined,
      }
    : {
        id: '',
        name: order.guestName || shippingAddress.name || 'Guest',
        email: order.guestEmail || text(rawAddress.email),
        phone: order.guestPhone ?? undefined,
      };

  return {
    ...order,
    /** True for guest-checkout orders not (yet) attached to an account. */
    guest: !order.customerId && Boolean(order.guestEmail),
    orderNumber: order.number,
    status: String(order.status).toLowerCase(),
    paymentStatus: String(order.paymentStatus).toLowerCase(),
    fulfillmentStatus: String(order.fulfillmentStatus).toLowerCase(),
    subtotal: toNumber(order.subtotal),
    discountTotal: toNumber(order.discountTotal),
    taxTotal: toNumber(order.taxTotal),
    shippingTotal: toNumber(order.shippingTotal),
    grandTotal: toNumber(order.grandTotal),
    total: toNumber(order.grandTotal),
    customer,
    customerName: customer.name,
    shippingAddress,
    billingAddress,
    internalNotes: order.internalNotes ?? '',
    /** The issued invoice (GET /orders/:id/invoice downloads it), or null. */
    invoice: order.invoice
      ? { number: order.invoice.number, issuedAt: order.invoice.issuedAt }
      : null,
    refundRequest: order.refundRequestedAt
      ? {
          requestedAt: order.refundRequestedAt,
          reason: order.refundRequestReason ?? '',
          requestedById: order.refundRequestedById ?? null,
        }
      : null,
    items: (order.items ?? []).map((item: any) => ({
      ...item,
      productId: item.productId ?? '',
      productName: item.name,
      unitPrice: toNumber(item.unitPrice),
      totalPrice: toNumber(item.totalPrice),
      taxRate: toNumber(item.taxRate),
    })),
    timeline: (order.timeline ?? []).map((event: any) => ({
      ...event,
      label: titleCase(String(event.status)),
      description: event.note ?? '',
      happenedAt: event.createdAt,
    })),
  };
};
