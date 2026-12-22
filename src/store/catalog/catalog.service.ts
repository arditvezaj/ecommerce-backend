import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { toNumber } from '../../common/utils/number';
import { cached } from '../../common/cache/redis';
import { CATEGORY_TEXT, localized } from '../../common/i18n/localize';
import { requestedLocale } from '../../common/i18n/request-locale';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../../common/utils/pagination';
import { resolveOrderBy } from '../../common/utils/sort';
import {
  isOnlineProvider,
  OrderPaymentsService,
} from '../../payments/order-payments.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  effectivePrice,
  presentCategoryRef,
  presentPublicReview,
  presentStoreProduct,
  STORE_PRODUCT_INCLUDE,
} from '../common/store-presenters';
import { StoreSettingsService } from '../common/store-settings.service';
import { isUuid } from '../common/store.types';
import { searchProductIds } from './product-search';
import { StoreProductQueryDto, StoreReviewQueryDto } from './dto/catalog.dto';
import { err } from '../../common/i18n/translate';

const PRODUCT_SORTS = {
  createdAt: 'createdAt',
  newest: 'createdAt',
  price: 'basePrice',
  basePrice: 'basePrice',
  name: 'name',
};

/** With Redis, categories and brands may be this old. */
const CACHE_SECONDS = 30;

const byIdOrSlug = (value: string) =>
  isUuid(value) ? { id: value } : { slug: value };

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: StoreSettingsService,
    @Optional() private readonly payments?: OrderPaymentsService,
  ) {}

  async config() {
    const [settings, shippingMethods, paymentMethods] = await Promise.all([
      this.store.settings(),
      this.prisma.shippingMethod.findMany({
        where: { active: true },
        orderBy: { baseRate: 'asc' },
      }),
      this.prisma.paymentMethod.findMany({
        where: { active: true },
        orderBy: { name: 'asc' },
        // `config` may hold provider credentials and is never exposed.
        select: {
          id: true,
          name: true,
          code: true,
          provider: true,
          description: true,
        },
      }),
    ]);
    return {
      storeName: settings?.storeName ?? 'AG Market',
      storeDescription: settings?.storeDescription ?? '',
      storeLogoUrl: settings?.storeLogoUrl ?? null,
      currency: settings?.currency ?? 'EUR',
      supportEmail: settings?.supportEmail ?? null,
      returnWindowDays: settings?.returnWindowDays ?? 14,
      /** Points per currency unit spent, and what a point is worth; null when off. */
      loyalty: settings?.loyaltyEnabled
        ? {
            pointsPerUnit: settings.loyaltyPointsPerUnit,
            pointValue: toNumber(settings.loyaltyPointValue),
            referralPoints: settings.referralPoints,
          }
        : null,
      /** Which sign-in buttons to show. */
      socialLogin: {
        google: Boolean(process.env.GOOGLE_CLIENT_IDS),
        apple: Boolean(process.env.APPLE_CLIENT_IDS),
      },
      shippingMethods: shippingMethods.map((method) => ({
        id: method.id,
        name: method.name,
        code: method.code,
        price: toNumber(method.baseRate),
        estimatedDays: method.estimatedDays ?? null,
        description: method.description ?? null,
        freeShippingThreshold: freeShippingThreshold(method.rules),
      })),
      // Online (Stripe) methods are offered only while Stripe is configured.
      paymentMethods: paymentMethods
        .filter(
          (method) =>
            !isOnlineProvider(method.provider) || this.payments?.onlineEnabled,
        )
        .map((method) => ({
          ...method,
          provider: method.provider ?? null,
          description: method.description ?? null,
          /** Paid in the app with the Stripe Payment Sheet right after checkout. */
          online: isOnlineProvider(method.provider),
        })),
      /** Publishable key for initStripe(); null when online payment is off. */
      stripePublishableKey: this.payments?.onlineEnabled
        ? this.payments.publishableKey
        : null,
    };
  }

  /**
   * Home-screen banners that are live right now. A banner advertising a coupon
   * is hidden while that coupon can't be used (inactive, outside its dates or
   * used up), so customers are never shown a code that fails at checkout.
   */
  async promotions(language?: string) {
    const now = new Date();
    const live = {
      active: true,
      OR: [{ startsAt: null }, { startsAt: { lte: now } }],
      AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
    };
    const promotions = await this.prisma.promotion.findMany({
      where: live,
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
    });
    const codes = promotions
      .map((promo) => promo.couponCode)
      .filter((code): code is string => Boolean(code));
    const coupons = codes.length
      ? await this.prisma.coupon.findMany({
          where: { code: { in: codes }, ...live },
        })
      : [];
    const usable = new Map(
      coupons
        .filter(
          (coupon) =>
            coupon.usageLimit === null || coupon.usageCount < coupon.usageLimit,
        )
        .map((coupon) => [coupon.code, coupon]),
    );

    return promotions
      .filter((promo) => !promo.couponCode || usable.has(promo.couponCode))
      .map((promo) => {
        const coupon = promo.couponCode
          ? usable.get(promo.couponCode)
          : undefined;
        return {
          id: promo.id,
          slug: promo.slug,
          ...localizePromotion(promo, language),
          theme: promo.theme,
          imageUrl: promo.imageUrl,
          link: { type: promo.linkType, value: promo.linkValue },
          endsAt: promo.endsAt,
          coupon: coupon
            ? {
                code: coupon.code,
                type: coupon.type,
                value: toNumber(coupon.value),
                minimumOrderValue:
                  coupon.minimumOrderValue === null
                    ? null
                    : toNumber(coupon.minimumOrderValue),
              }
            : null,
        };
      });
  }

  categories() {
    return cached(
      `store:categories:${requestedLocale() ?? 'default'}`,
      CACHE_SECONDS,
      () => this.categoryTree(),
    );
  }

  private async categoryTree() {
    const rows = await this.activeCategories();
    const nodes = new Map(
      rows.map((row) => [
        row.id,
        { ...this.presentCategory(row), children: [] as any[] },
      ]),
    );
    const roots: any[] = [];
    for (const row of rows) {
      const node = nodes.get(row.id)!;
      if (!row.parentId) roots.push(node);
      // Children of inactive parents are hidden along with their parent.
      else nodes.get(row.parentId)?.children.push(node);
    }
    return roots;
  }

  async category(idOrSlug: string) {
    const category = await this.prisma.category.findFirst({
      where: { ...byIdOrSlug(idOrSlug), active: true },
      include: {
        parent: {
          select: { id: true, name: true, slug: true, translations: true },
        },
        children: {
          where: { active: true },
          orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
          include: this.categoryCount,
        },
        ...this.categoryCount,
      },
    });
    if (!category) throw new NotFoundException(err('category.notFound'));
    return {
      ...this.presentCategory(category),
      parent: presentCategoryRef(category.parent),
      children: category.children.map((child) => this.presentCategory(child)),
    };
  }

  brands() {
    return cached('store:brands', CACHE_SECONDS, () => this.activeBrands());
  }

  private async activeBrands() {
    const rows = await this.prisma.brand.findMany({
      where: { active: true },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: this.categoryCount,
    });
    return rows.map((row) => this.presentBrand(row));
  }

  async brand(idOrSlug: string) {
    const brand = await this.prisma.brand.findFirst({
      where: { ...byIdOrSlug(idOrSlug), active: true },
      include: this.categoryCount,
    });
    if (!brand) throw new NotFoundException(err('brand.notFound'));
    return this.presentBrand(brand);
  }

  async products(query: StoreProductQueryDto) {
    const where = await this.productWhere(query);
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        include: STORE_PRODUCT_INCLUDE,
        orderBy: [
          resolveOrderBy(
            query,
            PRODUCT_SORTS,
          ) as Prisma.ProductOrderByWithRelationInput,
          { id: 'asc' },
        ],
        ...toSkipTake(query),
      }),
      this.prisma.product.count({ where }),
    ]);
    return collectionResponse(
      await this.presentProducts(rows),
      totalItems,
      query,
    );
  }

  /** Names to offer while typing in the search box. */
  async suggestions(query: string) {
    const search = containsInsensitive(query);
    if (!search || query.trim().length < 2)
      return { products: [], categories: [], brands: [] };
    const ids = await searchProductIds(this.prisma, query, 6);
    const [products, categories, brands] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: ids } },
        include: STORE_PRODUCT_INCLUDE,
      }),
      this.prisma.category.findMany({
        where: { active: true, name: search },
        orderBy: { displayOrder: 'asc' },
        take: 4,
      }),
      this.prisma.brand.findMany({
        where: { active: true, name: search },
        orderBy: { displayOrder: 'asc' },
        take: 4,
        select: { id: true, name: true, slug: true, logoUrl: true },
      }),
    ]);
    const presented = await this.presentProducts(products);
    return {
      products: ids.flatMap((id) => {
        const product = presented.find((row) => row.id === id);
        return product
          ? [
              {
                id,
                name: product.name,
                slug: product.slug,
                thumbnailUrl: product.thumbnailUrl,
                price: product.price,
              },
            ]
          : [];
      }),
      categories: categories.map(presentCategoryRef),
      brands,
    };
  }

  /** Sizes, colors and price range to filter by, optionally within a category. */
  async filters(query: { categoryId?: string; categorySlug?: string }) {
    const scope = await this.categoryScope(
      query.categoryId,
      query.categorySlug,
    );
    const where = {
      status: 'ACTIVE' as const,
      categoryId: scope ? { in: scope } : undefined,
    };
    const [variants, prices] = await Promise.all([
      this.prisma.productVariant.findMany({
        where: { product: where },
        select: { options: true },
      }),
      this.prisma.product.findMany({
        where,
        select: { basePrice: true, discountPrice: true },
      }),
    ]);
    const values = (key: 'size' | 'color') => [
      ...new Set(
        variants
          .map((row) => (row.options as Record<string, unknown> | null)?.[key])
          .filter(
            (value): value is string =>
              typeof value === 'string' && value !== '',
          ),
      ),
    ];
    const amounts = prices.map(effectivePrice);
    return {
      sizes: values('size'),
      colors: values('color').sort(),
      minPrice: amounts.length ? amounts.reduce((a, b) => Math.min(a, b)) : 0,
      maxPrice: amounts.length ? amounts.reduce((a, b) => Math.max(a, b)) : 0,
    };
  }

  /** Products that appear most often in the same orders as this one. */
  async boughtTogether(productId: string) {
    await this.ensureActiveProduct(productId);
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT other."productId" AS "id"
      FROM "OrderItem" mine
      JOIN "OrderItem" other ON other."orderId" = mine."orderId"
        AND other."productId" <> mine."productId"
      JOIN "Order" o ON o."id" = mine."orderId" AND o."status" NOT IN ('CANCELLED', 'REFUNDED')
      JOIN "Product" p ON p."id" = other."productId" AND p."status" = 'ACTIVE'
      WHERE mine."productId" = ${productId}::uuid
      GROUP BY other."productId"
      ORDER BY COUNT(DISTINCT other."orderId") DESC, other."productId"
      LIMIT 8`;
    return this.productsInOrder(rows.map((row) => row.id));
  }

  /** Active products by id, keeping the given order. */
  async productsInOrder(ids: string[]) {
    if (!ids.length) return [];
    const products = await this.prisma.product.findMany({
      where: { id: { in: ids }, status: 'ACTIVE' },
      include: STORE_PRODUCT_INCLUDE,
    });
    const byId = new Map(products.map((product) => [product.id, product]));
    return this.presentProducts(
      ids.map((id) => byId.get(id)).filter((product) => product !== undefined),
    );
  }

  async product(idOrSlug: string) {
    const product = await this.prisma.product.findFirst({
      where: { ...byIdOrSlug(idOrSlug), status: 'ACTIVE' },
      include: STORE_PRODUCT_INCLUDE,
    });
    if (!product) throw new NotFoundException(err('product.notFound'));
    const related = product.categoryId
      ? await this.prisma.product.findMany({
          where: {
            status: 'ACTIVE',
            categoryId: product.categoryId,
            id: { not: product.id },
          },
          include: STORE_PRODUCT_INCLUDE,
          orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
          take: 8,
        })
      : [];
    const [presented, ...relatedProducts] = await this.presentProducts([
      product,
      ...related,
    ]);
    return { ...presented, relatedProducts };
  }

  async productReviews(productId: string, query: StoreReviewQueryDto) {
    await this.ensureActiveProduct(productId);
    const where: Prisma.ReviewWhereInput = { productId, status: 'APPROVED' };
    const [rows, totalItems, average, distribution] =
      await this.prisma.$transaction([
        this.prisma.review.findMany({
          where,
          orderBy: resolveOrderBy(query, {
            createdAt: 'createdAt',
            rating: 'rating',
          }),
          ...toSkipTake(query),
        }),
        this.prisma.review.count({ where }),
        this.prisma.review.aggregate({ where, _avg: { rating: true } }),
        this.prisma.review.groupBy({
          by: ['rating'],
          where,
          orderBy: { rating: 'asc' },
          _count: { _all: true },
        }),
      ]);
    const counts = Object.fromEntries(
      [1, 2, 3, 4, 5].map((star) => [star, 0]),
    ) as Record<number, number>;
    for (const row of distribution) {
      const count = row._count;
      counts[row.rating] =
        typeof count === 'object' && count ? (count._all ?? 0) : 0;
    }
    return {
      ...collectionResponse(rows.map(presentPublicReview), totalItems, query),
      summary: {
        average: Math.round((average._avg.rating ?? 0) * 10) / 10,
        count: totalItems,
        distribution: counts,
      },
    };
  }

  /** Presents products with batched ratings and the store currency. */
  async presentProducts(rows: any[]) {
    const [ratings, currency] = await Promise.all([
      this.store.ratings(rows.map((row) => row.id)),
      this.store.currency(),
    ]);
    return rows.map((row) =>
      presentStoreProduct(row, ratings.get(row.id), currency),
    );
  }

  async ensureActiveProduct(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: 'ACTIVE' },
      select: { id: true, name: true },
    });
    if (!product) throw new NotFoundException(err('product.notFound'));
    return product;
  }

  private async productWhere(
    query: StoreProductQueryDto,
  ): Promise<Prisma.ProductWhereInput> {
    const and: Prisma.ProductWhereInput[] = [];
    if (query.search?.trim()) {
      and.push({
        id: { in: await searchProductIds(this.prisma, query.search) },
      });
    }
    const options = [
      ...(query.size
        ? [{ options: { path: ['size'], equals: query.size } }]
        : []),
      ...(query.color
        ? [{ options: { path: ['color'], equals: query.color } }]
        : []),
    ];
    if (options.length) and.push({ variants: { some: { AND: options } } });
    if (query.minRating) {
      const rated = await this.prisma.review.groupBy({
        by: ['productId'],
        where: { status: 'APPROVED', productId: { not: null } },
        having: { rating: { _avg: { gte: query.minRating } } },
      });
      and.push({ id: { in: rated.map((row) => row.productId as string) } });
    }
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      const range = { gte: query.minPrice, lte: query.maxPrice };
      and.push({
        OR: [
          { discountPrice: range },
          { discountPrice: null, basePrice: range },
        ],
      });
    }
    if (query.inStock) {
      and.push({
        availability: { not: 'UNAVAILABLE' },
        OR: [{ trackInventory: false }, { stock: { gt: 0 } }],
      });
    }
    if (query.onSale) {
      and.push({ discountPrice: { not: null } });
    }
    if (query.brandIds?.length) {
      and.push({ brandId: { in: query.brandIds } });
    }
    if (query.brandSlug) {
      and.push({ brand: { slug: query.brandSlug } });
    }
    const categoryIds = await this.categoryScope(
      query.categoryId,
      query.categorySlug,
    );
    return {
      status: 'ACTIVE',
      brandId: query.brandId,
      featured: query.featured,
      categoryId: categoryIds ? { in: categoryIds } : undefined,
      AND: and.length ? and : undefined,
    };
  }

  /** The requested category plus all of its active descendants. */
  private async categoryScope(categoryId?: string, categorySlug?: string) {
    if (!categoryId && !categorySlug) return undefined;
    const rows = await this.prisma.category.findMany({
      where: { active: true },
      select: { id: true, slug: true, parentId: true },
    });
    const root = rows.find((row) =>
      categoryId ? row.id === categoryId : row.slug === categorySlug,
    );
    if (!root) return [];
    const scope = new Set([root.id]);
    let added = true;
    while (added) {
      added = false;
      for (const row of rows) {
        if (row.parentId && scope.has(row.parentId) && !scope.has(row.id)) {
          scope.add(row.id);
          added = true;
        }
      }
    }
    return [...scope];
  }

  private activeCategories() {
    return this.prisma.category.findMany({
      where: { active: true },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: this.categoryCount,
    });
  }

  private readonly categoryCount = {
    _count: { select: { products: { where: { status: 'ACTIVE' as const } } } },
  };

  private presentCategory(row: any) {
    const category = localized(row, CATEGORY_TEXT);
    return {
      id: category.id,
      name: category.name,
      slug: category.slug,
      description: category.description ?? '',
      imageUrl: category.imageUrl ?? null,
      parentId: category.parentId ?? null,
      displayOrder: category.displayOrder,
      productCount: category._count?.products ?? 0,
    };
  }

  private presentBrand(brand: any) {
    return {
      id: brand.id,
      name: brand.name,
      slug: brand.slug,
      description: brand.description ?? '',
      logoUrl: brand.logoUrl ?? null,
      displayOrder: brand.displayOrder,
      productCount: brand._count?.products ?? 0,
    };
  }
}

/** Optional `rules.freeShippingThreshold` on a shipping method. */
export const freeShippingThreshold = (rules: unknown): number | null => {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return null;
  const value = Number(
    (rules as Record<string, unknown>).freeShippingThreshold,
  );
  return Number.isFinite(value) && value > 0 ? value : null;
};

type PromotionCopy = {
  title: string;
  subtitle: string | null;
  badge: string | null;
  ctaLabel: string | null;
};

/**
 * Banner copy in the requested language (e.g. "sq", "sr" or "sr-Latn-RS"),
 * falling back field by field to the English columns.
 */
export function localizePromotion(
  promo: PromotionCopy & { translations: unknown },
  language?: string,
): PromotionCopy {
  const base: PromotionCopy = {
    title: promo.title,
    subtitle: promo.subtitle,
    badge: promo.badge,
    ctaLabel: promo.ctaLabel,
  };
  const code = language
    ?.trim()
    .toLowerCase()
    .split(/[-_,;]/)[0];
  const all = promo.translations;
  if (!code || !all || typeof all !== 'object') return base;
  const copy = (all as Record<string, unknown>)[code];
  if (!copy || typeof copy !== 'object') return base;
  const pick = (field: keyof PromotionCopy) => {
    const value = (copy as Record<string, unknown>)[field];
    return typeof value === 'string' && value.trim() ? value : base[field];
  };
  return {
    title: pick('title') ?? base.title,
    subtitle: pick('subtitle'),
    badge: pick('badge'),
    ctaLabel: pick('ctaLabel'),
  };
}
