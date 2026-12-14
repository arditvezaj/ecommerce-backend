import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { toNumber } from '../../common/utils/number';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../../common/utils/pagination';
import { resolveOrderBy } from '../../common/utils/sort';
import { PrismaService } from '../../prisma/prisma.service';
import {
  presentPublicReview,
  presentStoreProduct,
  STORE_PRODUCT_INCLUDE,
} from '../common/store-presenters';
import { StoreSettingsService } from '../common/store-settings.service';
import { isUuid } from '../common/store.types';
import { StoreProductQueryDto, StoreReviewQueryDto } from './dto/catalog.dto';

const PRODUCT_SORTS = {
  createdAt: 'createdAt',
  newest: 'createdAt',
  price: 'basePrice',
  basePrice: 'basePrice',
  name: 'name',
};

const byIdOrSlug = (value: string) =>
  isUuid(value) ? { id: value } : { slug: value };

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: StoreSettingsService,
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
      storeName: settings?.storeName ?? 'Store',
      storeDescription: settings?.storeDescription ?? '',
      storeLogoUrl: settings?.storeLogoUrl ?? null,
      currency: settings?.currency ?? 'USD',
      supportEmail: settings?.supportEmail ?? null,
      shippingMethods: shippingMethods.map((method) => ({
        id: method.id,
        name: method.name,
        code: method.code,
        price: toNumber(method.baseRate),
        estimatedDays: method.estimatedDays ?? null,
        description: method.description ?? null,
        freeShippingThreshold: freeShippingThreshold(method.rules),
      })),
      paymentMethods: paymentMethods.map((method) => ({
        ...method,
        provider: method.provider ?? null,
        description: method.description ?? null,
      })),
    };
  }

  async categories() {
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
        parent: { select: { id: true, name: true, slug: true } },
        children: {
          where: { active: true },
          orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
          include: this.categoryCount,
        },
        ...this.categoryCount,
      },
    });
    if (!category) throw new NotFoundException('Category not found.');
    return {
      ...this.presentCategory(category),
      parent: category.parent,
      children: category.children.map((child) => this.presentCategory(child)),
    };
  }

  async brands() {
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
    if (!brand) throw new NotFoundException('Brand not found.');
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

  async product(idOrSlug: string) {
    const product = await this.prisma.product.findFirst({
      where: { ...byIdOrSlug(idOrSlug), status: 'ACTIVE' },
      include: STORE_PRODUCT_INCLUDE,
    });
    if (!product) throw new NotFoundException('Product not found.');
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
    if (!product) throw new NotFoundException('Product not found.');
    return product;
  }

  private async productWhere(
    query: StoreProductQueryDto,
  ): Promise<Prisma.ProductWhereInput> {
    const and: Prisma.ProductWhereInput[] = [];
    const search = containsInsensitive(query.search);
    if (search) {
      and.push({
        OR: [
          { name: search },
          { sku: search },
          { shortDescription: search },
          { description: search },
        ],
      });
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
      and.push({ OR: [{ trackInventory: false }, { stock: { gt: 0 } }] });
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

  private presentCategory(category: any) {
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
