import { Injectable } from '@nestjs/common';
import type { Coupon, Prisma } from '@prisma/client';
import { localized } from '../../common/i18n/localize';
import { t } from '../../common/i18n/translate';
import { countryCode, plain } from '../../common/utils/country';
import { roundMoney, toNumber } from '../../common/utils/number';
import { PrismaService } from '../../prisma/prisma.service';
import { freeShippingThreshold } from '../catalog/catalog.service';
import { hashGiftCardCode } from '../../gift-cards/gift-card-ledger';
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
  /** Where it ships to: decides zone rates and destination tax. */
  destination?: { country?: string; city?: string };
  giftCardCode?: string;
  /** Loyalty points to spend; signed-in customers only. */
  loyaltyPoints?: number;
  /** Who is buying, for per-customer coupon rules and points. */
  customerId?: string;
  email?: string;
  /** Re-pricing an order that already uses the coupon: skip its limits and dates. */
  couponAlreadyUsed?: boolean;
  /** For creating an order: names in the store's language, plus unit costs. */
  forOrder?: boolean;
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
  /** This line's share of the discount (coupon and points). */
  discount?: number;
  /** Only with `forOrder`; never sent to customers. */
  costPrice?: number | null;
}

/** Product facts pricing needs but customers don't see. */
interface LineFacts {
  categoryIds: string[];
  weightGrams: number;
  taxClass: string;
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
    /** Points spent and the discount they give (already in discountTotal). */
    loyaltyPointsUsed: number;
    loyaltyDiscount: number;
    loyaltyError?: string;
    giftCard: { id: string; last4: string; amount: number } | null;
    giftCardError?: string;
    /** What is left to pay after the gift card: `total` minus its amount. */
    amountDue: number;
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
  private readonly facts = new WeakMap<QuoteLine, LineFacts>();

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
      rows.map((row) => this.line(row, options.forOrder)),
      { ...options, customerId },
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
          ...this.line(
            { id: key, quantity: entry.quantity, product, variant: null },
            options.forOrder,
          ),
          variantId: entry.variantId,
          available: false,
          unavailableReason: t('cart.optionMismatch'),
        };
      }
      return this.line(
        { id: key, quantity: entry.quantity, product, variant },
        options.forOrder,
      );
    });
    return this.price(lines, options, client);
  }

  /** Every active delivery method, priced for these lines and address. */
  async shippingOptions(input: QuoteItemInput[], options: QuoteOptions) {
    const methods = await this.prisma.shippingMethod.findMany({
      where: { active: true },
      include: { rates: { include: { zone: true } } },
      orderBy: { baseRate: 'asc' },
    });
    const country = options.destination?.country
      ? countryCode(options.destination.country)
      : undefined;
    return Promise.all(
      methods.map(async (method) => {
        const { items, summary } = await this.quoteItems(input, {
          ...options,
          shippingMethodId: method.id,
        });
        const weight = items
          .filter((item) => item.available)
          .reduce(
            (sum, item) =>
              sum + (this.facts.get(item)?.weightGrams ?? 0) * item.quantity,
            0,
          );
        const rate = shippingRate(
          method.rates,
          country,
          options.destination?.city,
          weight,
        );
        return {
          id: method.id,
          name: method.name,
          description: method.description,
          estimatedDays: rate?.estimatedDays ?? method.estimatedDays,
          available: !summary.shippingError,
          price: summary.shippingTotal,
        };
      }),
    );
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
    const country = options.destination?.country
      ? countryCode(options.destination.country)
      : undefined;
    if (settings?.taxMode === 'DESTINATION' && country)
      await this.applyDestinationTax(items, country, client);
    const subtotal = roundMoney(
      payable.reduce((sum, item) => sum + item.lineTotal, 0),
    );

    let coupon: QuoteCoupon | null = null;
    let couponError: string | undefined;
    let discountTotal = 0;
    let freeShipping = false;
    /** Unrounded discount per payable line. */
    const discounts = payable.map(() => 0);
    const code = options.couponCode?.trim().toUpperCase();
    if (code) {
      const record = await client.coupon.findUnique({ where: { code } });
      const eligible =
        record && !couponRejectionSkips(options, record, subtotal)
          ? await this.eligibleLines(record, payable, client)
          : [];
      const eligibleTotal = roundMoney(
        eligible.reduce((sum, index) => sum + payable[index].lineTotal, 0),
      );
      const rejection = options.couponAlreadyUsed
        ? null
        : (couponRejection(record, subtotal) ??
          (record && !eligible.length && payable.length
            ? t('coupon.noEligibleItems')
            : null) ??
          (record
            ? await this.customerRejection(record, options, client)
            : null));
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
        discountTotal = couponDiscount(
          coupon.type,
          coupon.value,
          eligibleTotal,
        );
        for (const index of eligible)
          discounts[index] =
            (discountTotal * payable[index].lineTotal) / (eligibleTotal || 1);
        freeShipping = coupon.type === 'FREE_SHIPPING';
      }
    }

    // Points come off what the coupon left of the goods.
    let loyaltyPointsUsed = 0;
    let loyaltyDiscount = 0;
    let loyaltyError: string | undefined;
    if (options.loyaltyPoints) {
      const pointValue = toNumber(settings?.loyaltyPointValue);
      const owner = options.customerId
        ? await client.customer.findUnique({
            where: { id: options.customerId },
            select: { loyaltyPoints: true },
          })
        : null;
      if (!settings?.loyaltyEnabled || !owner || pointValue <= 0) {
        loyaltyError = t('loyalty.unavailable');
      } else if (options.loyaltyPoints > owner.loyaltyPoints) {
        loyaltyError = t('loyalty.notEnough', { points: owner.loyaltyPoints });
      } else {
        const open = roundMoney(subtotal - discountTotal);
        // Never spend more points than the goods cost.
        loyaltyPointsUsed = Math.min(
          options.loyaltyPoints,
          Math.ceil(roundMoney(open / pointValue)),
        );
        loyaltyDiscount = Math.min(
          roundMoney(loyaltyPointsUsed * pointValue),
          open,
        );
        payable.forEach((item, index) => {
          discounts[index] +=
            (loyaltyDiscount * (item.lineTotal - discounts[index])) /
            (open || 1);
        });
        discountTotal = roundMoney(discountTotal + loyaltyDiscount);
      }
    }

    let shippingMethod: Quote['summary']['shippingMethod'] = null;
    let shippingError: string | undefined;
    let shippingTotal = 0;
    if (options.shippingMethodId) {
      const method = await client.shippingMethod.findFirst({
        where: { id: options.shippingMethodId, active: true },
        include: { rates: { include: { zone: true } } },
      });
      if (!method) {
        shippingError = t('shipping.unavailable');
      } else {
        const threshold = freeShippingThreshold(method.rules);
        const weight = payable.reduce(
          (sum, item) =>
            sum + (this.facts.get(item)?.weightGrams ?? 0) * item.quantity,
          0,
        );
        const rate = shippingRate(
          method.rates ?? [],
          country,
          options.destination?.city,
          weight,
        );
        if (rate === null) shippingError = t('shipping.notDelivered');
        const price = toNumber(rate ? rate.price : method.baseRate);
        shippingTotal =
          freeShipping ||
          (threshold !== null && subtotal >= threshold) ||
          payable.length === 0
            ? 0
            : roundMoney(price);
        shippingMethod = { id: method.id, name: method.name, price };
      }
    }

    // Tax is charged on what the customer actually pays for goods, so each
    // line's share of the discount reduces its taxable amount.
    const taxTotal = roundMoney(
      payable.reduce(
        (sum, item, index) =>
          sum + ((item.lineTotal - discounts[index]) * item.taxRate) / 100,
        0,
      ),
    );
    payable.forEach((item, index) => {
      item.discount = roundMoney(discounts[index]);
    });
    const total = roundMoney(
      subtotal - discountTotal + taxTotal + shippingTotal,
    );

    // A gift card is a way to pay, not a discount: tax and total stay the same.
    let giftCard: Quote['summary']['giftCard'] = null;
    let giftCardError: string | undefined;
    if (options.giftCardCode) {
      const card = await client.giftCard.findUnique({
        where: { codeHash: hashGiftCardCode(options.giftCardCode) },
      });
      if (
        !card?.active ||
        (card.expiresAt !== null && card.expiresAt <= new Date())
      ) {
        giftCardError = t('giftCard.invalid');
      } else if (toNumber(card.balance) <= 0) {
        giftCardError = t('giftCard.empty');
      } else {
        giftCard = {
          id: card.id,
          last4: card.last4,
          amount: Math.min(toNumber(card.balance), total),
        };
      }
    }

    return {
      items,
      summary: {
        itemCount: payable.reduce((sum, item) => sum + item.quantity, 0),
        subtotal,
        discountTotal,
        taxTotal,
        shippingTotal,
        total,
        currency: settings?.currency ?? 'EUR',
        coupon,
        ...(couponError ? { couponError } : {}),
        shippingMethod,
        ...(shippingError ? { shippingError } : {}),
        loyaltyPointsUsed,
        loyaltyDiscount,
        ...(loyaltyError ? { loyaltyError } : {}),
        giftCard,
        ...(giftCardError ? { giftCardError } : {}),
        amountDue: roundMoney(total - (giftCard?.amount ?? 0)),
      },
    };
  }

  /** Replaces product tax rates with the tax rule of the delivery country. */
  private async applyDestinationTax(
    items: QuoteLine[],
    country: string,
    client: Prisma.TransactionClient,
  ) {
    const rules = await client.taxRule.findMany({
      where: { active: true, country },
      orderBy: { rate: 'desc' },
    });
    if (!rules.length) return;
    for (const item of items) {
      const taxClass = this.facts.get(item)?.taxClass ?? 'standard';
      const rule =
        rules.find((candidate) => candidate.taxClass === taxClass) ??
        rules.find((candidate) => candidate.taxClass === 'standard');
      if (rule) item.taxRate = toNumber(rule.rate);
    }
  }

  /** Indexes of the lines a coupon discounts. */
  private async eligibleLines(
    coupon: Coupon,
    lines: QuoteLine[],
    client: Prisma.TransactionClient,
  ) {
    const products = coupon.productIds ?? [];
    const wanted = new Set(coupon.categoryIds ?? []);
    const all = lines.map((_, index) => index);
    if (!products.length && !wanted.size) return all;
    if (wanted.size) {
      const categories = await client.category.findMany({
        select: { id: true, parentId: true },
      });
      for (let grown = true; grown;) {
        grown = false;
        for (const { id, parentId } of categories) {
          if (parentId && wanted.has(parentId) && !wanted.has(id)) {
            wanted.add(id);
            grown = true;
          }
        }
      }
    }
    return all.filter(
      (index) =>
        products.includes(lines[index].productId) ||
        this.facts.get(lines[index])?.categoryIds.some((id) => wanted.has(id)),
    );
  }

  /** Per-customer rules; a guest is recognised by email once it is known. */
  private async customerRejection(
    coupon: Coupon,
    options: QuoteOptions,
    client: Prisma.TransactionClient,
  ) {
    if (!coupon.perCustomerLimit && !coupon.firstOrderOnly) return null;
    const email = options.email?.toLowerCase().trim();
    if (!options.customerId && !email) return null;
    const who = [
      ...(options.customerId ? [{ customerId: options.customerId }] : []),
    ];
    if (coupon.perCustomerLimit) {
      const uses = await client.couponRedemption.count({
        where: {
          couponId: coupon.id,
          OR: [...who, ...(email ? [{ email }] : [])],
        },
      });
      if (uses >= coupon.perCustomerLimit) return t('coupon.customerLimit');
    }
    if (coupon.firstOrderOnly) {
      const orders = await client.order.count({
        where: {
          status: { not: 'CANCELLED' },
          OR: [
            ...who,
            ...(email ? [{ guestEmail: email }, { customer: { email } }] : []),
          ],
        },
      });
      if (orders > 0) return t('coupon.firstOrderOnly');
    }
    return null;
  }

  private line(row: any, forOrder = false): QuoteLine {
    const product = forOrder ? row.product : localized(row.product, ['name']);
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

    const line: QuoteLine = {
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
      ...(forOrder
        ? {
            costPrice:
              product.costPrice === null || product.costPrice === undefined
                ? null
                : toNumber(product.costPrice),
          }
        : {}),
    };
    this.facts.set(line, {
      categoryIds: [product.categoryId, product.subcategoryId].filter(Boolean),
      weightGrams: product.weightGrams ?? 0,
      taxClass: product.taxClass ?? 'standard',
    });
    return line;
  }
}

/** Whether the basic checks already reject the coupon, so its lines don't matter. */
const couponRejectionSkips = (
  options: QuoteOptions,
  coupon: Coupon,
  subtotal: number,
) => !options.couponAlreadyUsed && couponRejection(coupon, subtotal) !== null;

type RateWithZone = Prisma.ShippingRateGetPayload<{ include: { zone: true } }>;

/**
 * The rate for a destination and parcel weight. City zones beat country
 * zones; then the lowest price wins. `undefined`: the method has no zone
 * rates, or the address isn't known yet (its base rate applies). `null`: it
 * doesn't deliver there.
 */
export function shippingRate(
  rates: RateWithZone[],
  country: string | undefined,
  city: string | undefined,
  weightGrams: number,
): RateWithZone | null | undefined {
  if (!rates.length || !country) return undefined;
  const town = city ? plain(city) : '';
  const matches = rates.filter(
    ({ zone, minWeightGrams, maxWeightGrams }) =>
      zone.active &&
      zone.countries.some((code) => countryCode(code) === country) &&
      (!zone.cities.length ||
        zone.cities.some((name) => plain(name) === town)) &&
      weightGrams >= minWeightGrams &&
      (maxWeightGrams === null || weightGrams < maxWeightGrams),
  );
  matches.sort(
    (a, b) =>
      Number(b.zone.cities.length > 0) - Number(a.zone.cities.length > 0) ||
      toNumber(a.price) - toNumber(b.price),
  );
  return matches[0] ?? null;
}
