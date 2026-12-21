import { Injectable } from '@nestjs/common';
import type { Coupon, Prisma } from '@prisma/client';
import { t } from '../../common/i18n/translate';
import { roundMoney, toNumber } from '../../common/utils/number';
import { PrismaService } from '../../prisma/prisma.service';
import { freeShippingThreshold } from '../catalog/catalog.service';
import { effectivePrice } from '../common/store-presenters';

export const MAX_LINE_QUANTITY = 99;

/** A line sent by the device (guest cart): no server cart involved. */
export interface QuoteItemInput {
  productId: string;
  variantId?: string | null;
  quantity: number;
}

export interface QuoteOptions {
  couponCode?: string;
  shippingMethodId?: string;
}

export interface QuoteLine {
  id: string;
  productId: string;
  variantId: string | null;
  name: string;
  variantName: string | null;
  sku: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  taxRate: number;
  available: boolean;
  unavailableReason: string | null;
  maxQuantity: number;
}

export interface QuoteCoupon {
  id: string;
  code: string;
  type: string;
  value: number;
  usageLimit: number | null;
}

export interface Quote {
  items: QuoteLine[];
  summary: {
    itemCount: number;
    subtotal: number;
    discountTotal: number;
    taxTotal: number;
    shippingTotal: number;
    total: number;
    currency: string;
    coupon: QuoteCoupon | null;
    couponError?: string;
    shippingMethod: { id: string; name: string; price: number } | null;
    shippingError?: string;
  };
}

/** Why a coupon cannot be applied to a subtotal, or null when it can. */
export function couponRejection(
  coupon: Pick<
    Coupon,
    | 'active'
    | 'startsAt'
    | 'endsAt'
    | 'usageLimit'
    | 'usageCount'
    | 'minimumOrderValue'
  > | null,
  subtotal: number,
  now = new Date(),
): string | null {
  if (!coupon || !coupon.active) return t('coupon.invalid');
  if (coupon.startsAt && coupon.startsAt > now) return t('coupon.notStarted');
  if (coupon.endsAt && coupon.endsAt < now) return t('coupon.expired');
  if (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit) {
    return t('coupon.usageLimit');
  }
  const minimum = toNumber(coupon.minimumOrderValue);
  if (minimum > 0 && subtotal < minimum) {
    return t('coupon.minimumOrder', { minimum: minimum.toFixed(2) });
  }
  return null;
}

/** Discount amount for an applicable coupon (free shipping is handled separately). */
export function couponDiscount(type: string, value: number, subtotal: number) {
  if (type === 'PERCENTAGE')
    return roundMoney((subtotal * Math.min(value, 100)) / 100);
  if (type === 'FIXED_AMOUNT') return roundMoney(Math.min(value, subtotal));
  return 0;
}

const PRODUCT_INCLUDE = {
  images: { orderBy: { position: 'asc' as const }, take: 1 },
  _count: { select: { variants: true } },
};

/**
 * Prices a cart: the customer's server-side cart (`quote`) or lines sent by
 * a guest's device (`quoteItems`). Shared by the cart endpoints and both
 * checkouts (which pass their transaction client), so what the customer sees
 * is exactly what the order is created with.
 */
@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  async quote(
    customerId: string,
    options: QuoteOptions = {},
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<Quote> {
    const rows = await client.cartItem.findMany({
      where: { customerId },
      orderBy: { createdAt: 'asc' },
      include: { variant: true, product: { include: PRODUCT_INCLUDE } },
    });
    return this.price(
      rows.map((row) => this.line(row)),
      options,
      client,
    );
  }

  /**
   * Prices lines that aren't in a server cart (guest checkout and quote).
   * Repeated product/variant pairs are merged. Lines whose product is gone or
   * whose option doesn't belong to it come back unavailable, like stale cart
   * lines, instead of failing the whole quote. Line ids are
   * `<productId>:<variantId or empty>`.
   */
  async quoteItems(
    input: QuoteItemInput[],
    options: QuoteOptions = {},
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<Quote> {
    const merged = new Map<string, Required<QuoteItemInput>>();
    for (const item of input) {
      const variantId = item.variantId ?? null;
      const key = `${item.productId}:${variantId ?? ''}`;
      const quantity = (merged.get(key)?.quantity ?? 0) + item.quantity;
      merged.set(key, {
        productId: item.productId,
        variantId,
        quantity: Math.min(quantity, MAX_LINE_QUANTITY),
      });
    }
    const entries = [...merged.entries()];
    const products = entries.length
      ? await client.product.findMany({
          where: {
            id: { in: [...new Set(entries.map(([, e]) => e.productId))] },
          },
          include: {
            ...PRODUCT_INCLUDE,
            variants: {
              where: {
                id: {
                  in: entries
                    .map(([, e]) => e.variantId)
                    .filter((id): id is string => Boolean(id)),
                },
              },
            },
          },
        })
      : [];
    const byId = new Map(products.map((product) => [product.id, product]));

    const lines = entries.map(([key, entry]): QuoteLine => {
      const product = byId.get(entry.productId);
      if (!product) return this.missingLine(key, entry, t('product.notFound'));
      const variant = entry.variantId
        ? product.variants.find((v) => v.id === entry.variantId)
        : null;
      if (entry.variantId && !variant) {
        return {
          ...this.line({
            id: key,
            quantity: entry.quantity,
            product,
            variant: null,
          }),
          variantId: entry.variantId,
          available: false,
          unavailableReason: t('cart.optionMismatch'),
        };
      }
      return this.line({ id: key, quantity: entry.quantity, product, variant });
    });
    return this.price(lines, options, client);
  }

  private missingLine(
    id: string,
    entry: Required<QuoteItemInput>,
    reason: string,
  ): QuoteLine {
    return {
      id,
      productId: entry.productId,
      variantId: entry.variantId,
      name: '',
      variantName: null,
      sku: '',
      imageUrl: null,
      quantity: entry.quantity,
      unitPrice: 0,
      lineTotal: 0,
      taxRate: 0,
      available: false,
      unavailableReason: reason,
      maxQuantity: 0,
    };
  }

  private async price(
    items: QuoteLine[],
    options: QuoteOptions,
    client: Prisma.TransactionClient,
  ): Promise<Quote> {
    const settings = await client.appSettings.findUnique({
      where: { singleton: true },
    });
    const payable = items.filter((item) => item.available);
    const subtotal = roundMoney(
      payable.reduce((sum, item) => sum + item.lineTotal, 0),
    );

    let coupon: QuoteCoupon | null = null;
    let couponError: string | undefined;
    let discountTotal = 0;
    let freeShipping = false;
    const code = options.couponCode?.trim().toUpperCase();
    if (code) {
      const record = await client.coupon.findUnique({ where: { code } });
      const rejection = couponRejection(record, subtotal);
      if (rejection || !record) {
        couponError = rejection ?? t('coupon.invalid');
      } else {
        coupon = {
          id: record.id,
          code: record.code,
          type: String(record.type),
          value: toNumber(record.value),
          usageLimit: record.usageLimit,
        };
        discountTotal = couponDiscount(coupon.type, coupon.value, subtotal);
        freeShipping = coupon.type === 'FREE_SHIPPING';
      }
    }

    let shippingMethod: Quote['summary']['shippingMethod'] = null;
    let shippingError: string | undefined;
    let shippingTotal = 0;
    if (options.shippingMethodId) {
      const method = await client.shippingMethod.findFirst({
        where: { id: options.shippingMethodId, active: true },
      });
      if (!method) {
        shippingError = t('shipping.unavailable');
      } else {
        const threshold = freeShippingThreshold(method.rules);
        const price = toNumber(method.baseRate);
        shippingTotal =
          freeShipping ||
          (threshold !== null && subtotal >= threshold) ||
          payable.length === 0
            ? 0
            : roundMoney(price);
        shippingMethod = { id: method.id, name: method.name, price };
      }
    }

    // Tax is charged on what the customer actually pays for goods, so an
    // order-level discount reduces each line's taxable amount proportionally.
    const discountRatio = subtotal > 0 ? 1 - discountTotal / subtotal : 0;
    const taxTotal = roundMoney(
      payable.reduce(
        (sum, item) => sum + (item.lineTotal * item.taxRate) / 100,
        0,
      ) * discountRatio,
    );

    return {
      items,
      summary: {
        itemCount: payable.reduce((sum, item) => sum + item.quantity, 0),
        subtotal,
        discountTotal,
        taxTotal,
        shippingTotal,
        total: roundMoney(subtotal - discountTotal + taxTotal + shippingTotal),
        currency: settings?.currency ?? 'EUR',
        coupon,
        ...(couponError ? { couponError } : {}),
        shippingMethod,
        ...(shippingError ? { shippingError } : {}),
      },
    };
  }

  private line(row: any): QuoteLine {
    const product = row.product;
    const variant = row.variant;
    const tracks = product.trackInventory !== false;
    const stock = variant ? variant.stock : product.stock;
    const maxQuantity = tracks
      ? Math.max(0, Math.min(stock, MAX_LINE_QUANTITY))
      : MAX_LINE_QUANTITY;
    const unitPrice = roundMoney(
      variant?.price !== null && variant?.price !== undefined
        ? toNumber(variant.price)
        : effectivePrice(product),
    );

    let unavailableReason: string | null = null;
    if (product.status !== 'ACTIVE' || product.availability === 'UNAVAILABLE')
      unavailableReason = t('cart.productUnavailable');
    else if (product._count?.variants > 0 && !variant)
      unavailableReason = t('cart.chooseOption');
    else if (maxQuantity === 0) unavailableReason = t('cart.outOfStock');
    else if (row.quantity > maxQuantity)
      unavailableReason = t('cart.onlyLeft', { count: maxQuantity });

    return {
      id: row.id,
      productId: product.id,
      variantId: variant?.id ?? null,
      name: product.name,
      variantName: variant?.name ?? null,
      sku: variant?.sku ?? product.sku,
      imageUrl: product.images?.[0]?.url ?? null,
      quantity: row.quantity,
      unitPrice,
      lineTotal: roundMoney(unitPrice * row.quantity),
      taxRate: toNumber(product.taxRate),
      available: unavailableReason === null,
      unavailableReason,
      maxQuantity,
    };
  }
}
