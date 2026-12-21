import { toNullableNumber, toNumber } from '../../common/utils/number';
import { canPayOnline } from '../../payments/order-payments.service';
import { presentInvoiceRef } from '../invoices/invoice-ref';

export interface RatingSummary {
  average: number;
  count: number;
}

const EMPTY_RATING: RatingSummary = { average: 0, count: 0 };

/** Shared Prisma include for presenting store products. */
export const STORE_PRODUCT_INCLUDE = {
  category: { select: { id: true, name: true, slug: true } },
  brand: { select: { id: true, name: true, slug: true } },
  images: { orderBy: { position: 'asc' as const } },
  variants: { orderBy: { createdAt: 'asc' as const } },
};

/** Price a customer pays for a product: the discount price when set. */
export const effectivePrice = (product: {
  basePrice: unknown;
  discountPrice?: unknown;
}) =>
  product.discountPrice !== null && product.discountPrice !== undefined
    ? toNumber(product.discountPrice)
    : toNumber(product.basePrice);

const optionString = (options: unknown, key: string) => {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return undefined;
  }
  const value = (options as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
};

export function presentStoreProduct(
  product: any,
  rating: RatingSummary = EMPTY_RATING,
  currency = 'EUR',
) {
  const price = effectivePrice(product);
  const basePrice = toNumber(product.basePrice);
  const discountPrice = toNullableNumber(product.discountPrice);
  const tracks = product.trackInventory !== false;
  const sellable = product.availability !== 'UNAVAILABLE';
  const images = (product.images ?? []).map((image: any) => ({
    id: image.id,
    url: image.url,
    alt: image.alt ?? '',
  }));

  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    sku: product.sku,
    description: product.description ?? '',
    shortDescription: product.shortDescription ?? '',
    price,
    basePrice,
    discountPrice,
    onSale: discountPrice !== null && discountPrice < basePrice,
    currency,
    images,
    thumbnailUrl: images[0]?.url ?? null,
    variants: (product.variants ?? []).map((variant: any) => ({
      id: variant.id,
      name: variant.name,
      sku: variant.sku,
      options: variant.options ?? {},
      size: optionString(variant.options, 'size'),
      color: optionString(variant.options, 'color'),
      price:
        variant.price !== null && variant.price !== undefined
          ? toNumber(variant.price)
          : price,
      stockQuantity: variant.stock,
      inStock: sellable && (!tracks || variant.stock > 0),
    })),
    category: product.category ?? null,
    brand: product.brand ?? null,
    stockQuantity: product.stock,
    inStock: sellable && (!tracks || product.stock > 0),
    featured: Boolean(product.featured),
    rating,
    seoTitle: product.seoTitle ?? '',
    seoDescription: product.seoDescription ?? '',
  };
}

const TIMELINE_LABELS: Record<string, string> = {
  PENDING: 'Order placed',
  PROCESSING: 'Processing',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
  PAID: 'Payment received',
  PAYMENT_FAILED: 'Payment failed',
};

export const canCustomerCancel = (order: {
  status: string;
  paymentStatus: string;
}) =>
  order.status === 'PENDING' ||
  (order.status === 'PROCESSING' && order.paymentStatus !== 'PAID');

/** Prisma include used for orders shown to customers. */
export const STORE_ORDER_INCLUDE = {
  items: {
    include: {
      product: {
        select: {
          images: { orderBy: { position: 'asc' as const }, take: 1 },
        },
      },
    },
  },
  timeline: { orderBy: { createdAt: 'asc' as const } },
  invoice: { select: { number: true, issuedAt: true } },
};

export interface MethodNames {
  shipping: Map<string, string>;
  payment: Map<string, string>;
}

/** Presents an order for its customer. Never includes internal notes. */
export function presentStoreOrder(order: any, methods?: MethodNames) {
  const method = (
    id: string | null | undefined,
    names?: Map<string, string>,
  ) => (id ? { id, name: names?.get(id) ?? '' } : null);

  return {
    id: order.id,
    orderNumber: order.number,
    number: order.number,
    status: String(order.status).toLowerCase(),
    paymentStatus: String(order.paymentStatus).toLowerCase(),
    fulfillmentStatus: String(order.fulfillmentStatus).toLowerCase(),
    /** "stripe" when paid online in the app, null for offline methods. */
    paymentProvider: order.paymentProvider ?? null,
    /** Show "Pay now": POST /store/orders/:id/payment returns Payment Sheet params. */
    canPay: canPayOnline(order),
    /** Unpaid online orders are cancelled automatically after this time. */
    paymentDueAt: canPayOnline(order) ? (order.paymentDueAt ?? null) : null,
    paidAt: order.paidAt ?? null,
    items: (order.items ?? []).map((item: any) => ({
      id: item.id,
      productId: item.productId,
      variantId: item.variantId,
      name: item.name,
      productName: item.name,
      sku: item.sku,
      quantity: item.quantity,
      unitPrice: toNumber(item.unitPrice),
      totalPrice: toNumber(item.totalPrice),
      taxRate: toNumber(item.taxRate),
      imageUrl: item.product?.images?.[0]?.url ?? null,
    })),
    subtotal: toNumber(order.subtotal),
    discountTotal: toNumber(order.discountTotal),
    taxTotal: toNumber(order.taxTotal),
    shippingTotal: toNumber(order.shippingTotal),
    total: toNumber(order.grandTotal),
    grandTotal: toNumber(order.grandTotal),
    shippingAddress: order.shippingAddress ?? {},
    billingAddress: order.billingAddress ?? {},
    couponCode: order.couponCode ?? null,
    customerNote: order.customerNote ?? null,
    shippingMethod: method(order.shippingMethodId, methods?.shipping),
    paymentMethod: method(order.paymentMethodId, methods?.payment),
    timeline: (order.timeline ?? []).map((event: any) => ({
      id: event.id,
      status: String(event.status).toLowerCase(),
      label: TIMELINE_LABELS[event.status] ?? String(event.status),
      description: event.note ?? '',
      happenedAt: event.createdAt,
    })),
    canCancel: canCustomerCancel(order),
    invoice: presentInvoiceRef(order.id, order.invoice),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

export function presentCustomer(customer: any) {
  return {
    id: customer.id,
    email: customer.email,
    name: customer.name,
    phone: customer.phone ?? null,
    avatarUrl: customer.avatarUrl ?? null,
    status: String(customer.status).toLowerCase(),
    emailVerified: Boolean(customer.emailVerifiedAt),
    createdAt: customer.createdAt,
  };
}

export function presentPublicReview(review: any) {
  return {
    id: review.id,
    productId: review.productId,
    authorName: review.customerName,
    rating: review.rating,
    title: review.title ?? null,
    comment: review.content,
    createdAt: review.createdAt,
  };
}
