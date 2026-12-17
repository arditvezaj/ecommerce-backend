import { Injectable } from '@nestjs/common';
import type { Coupon, Prisma } from '@prisma/client';
import { roundMoney, toNumber } from '../../common/utils/number';
import { PrismaService } from '../../prisma/prisma.service';
import { freeShippingThreshold } from '../catalog/catalog.service';
import { effectivePrice } from '../common/store-presenters';

export const MAX_LINE_QUANTITY = 99;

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
  if (!coupon || !coupon.active) return 'This coupon code is not valid.';
  if (coupon.startsAt && coupon.startsAt > now)
    return 'This coupon is not active yet.';
  if (coupon.endsAt && coupon.endsAt < now) return 'This coupon has expired.';
  if (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit) {
    return 'This coupon has reached its usage limit.';
  }
  const minimum = toNumber(coupon.minimumOrderValue);
  if (minimum > 0 && subtotal < minimum) {
    return `This coupon requires a minimum order of ${minimum.toFixed(2)}.`;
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

/**
 * Prices the customer's server-side cart. Shared by the cart endpoints and
 * checkout (which passes its transaction client), so what the customer sees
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
    const [rows, settings] = await Promise.all([
      client.cartItem.findMany({
        where: { customerId },
        orderBy: { createdAt: 'asc' },
        include: {
          variant: true,
          product: {
            include: {
              images: { orderBy: { position: 'asc' }, take: 1 },
              _count: { select: { variants: true } },
            },
          },
        },
      }),
      client.appSettings.findUnique({ where: { singleton: true } }),
    ]);

    const items = rows.map((row) => this.line(row));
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
        couponError = rejection ?? 'This coupon code is not valid.';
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
        shippingError = 'The selected shipping method is not available.';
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
        currency: settings?.currency ?? 'USD',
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
      unavailableReason = 'This product is no longer available.';
    else if (product._count?.variants > 0 && !variant)
      unavailableReason = 'Please choose an option.';
    else if (maxQuantity === 0) unavailableReason = 'Out of stock.';
    else if (row.quantity > maxQuantity)
      unavailableReason = `Only ${maxQuantity} left in stock.`;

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
