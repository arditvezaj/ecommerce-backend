import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  type ProductAvailability,
  type ProductStatus,
} from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { bulkResult } from '../common/utils/bulk';
import { csvExport, toCsv } from '../common/utils/csv';
import { toNullableNumber, toNumber } from '../common/utils/number';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { toSlug } from '../common/utils/slug';
import { resolveOrderBy } from '../common/utils/sort';
import { PrismaService } from '../prisma/prisma.service';
import {
  BulkProductStatusDto,
  CreateProductDto,
  ProductQueryDto,
  ProductVariantDto,
  UpdateProductDto,
} from './dto/product.dto';
import { cleanTranslations } from '../common/i18n/clean-translations';
import { PRODUCT_TEXT } from '../common/i18n/localize';
import { err, invalid, t } from '../common/i18n/translate';

const SORT_FIELDS = {
  name: 'name',
  sku: 'sku',
  basePrice: 'basePrice',
  stockQuantity: 'stock',
  stock: 'stock',
  status: 'status',
  featured: 'featured',
  updatedAt: 'updatedAt',
  createdAt: 'createdAt',
};

type PriceFields = {
  basePrice?: number;
  discountPrice?: number | null;
  costPrice?: number | null;
};

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list(query: ProductQueryDto) {
    const where = this.buildWhere(query);
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        include: this.include,
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.product.count({ where }),
    ]);

    return collectionResponse(
      rows.map((row) => this.present(row)),
      totalItems,
      query,
    );
  }

  async all() {
    const rows = await this.prisma.product.findMany({
      include: this.include,
      orderBy: { name: 'asc' },
    });
    return rows.map((row) => this.present(row));
  }

  async get(id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: this.include,
    });
    if (!product) throw new NotFoundException(err('product.notFound'));
    return this.present(product);
  }

  async create(dto: CreateProductDto, audit: AuditLogInput) {
    this.validatePrices(dto);
    const stock = this.resolveStock(dto.stock ?? 0, dto.variants);
    const { status, availability } = this.resolveStatusAndAvailability(
      dto,
      stock,
      dto.trackInventory ?? true,
    );
    const product = await this.prisma.product.create({
      data: {
        name: dto.name.trim(),
        slug: toSlug(dto.slug || dto.name),
        sku: dto.sku.trim(),
        description: dto.description,
        shortDescription: dto.shortDescription,
        seoTitle: dto.seoTitle,
        seoDescription: dto.seoDescription,
        featured: dto.featured ?? false,
        status: status ?? 'DRAFT',
        availability: availability ?? 'AVAILABLE',
        basePrice: dto.basePrice,
        discountPrice: dto.discountPrice,
        costPrice: dto.costPrice,
        taxRate: dto.taxRate ?? 0,
        barcode:
          dto.barcode?.trim() || (dto.barcode === undefined ? undefined : null),
        weightGrams: dto.weightGrams,
        taxClass: dto.taxClass?.trim().toLowerCase() || undefined,
        translations: cleanTranslations(dto.translations, PRODUCT_TEXT),
        stock,
        lowStockThreshold: dto.lowStockThreshold ?? 5,
        trackInventory: dto.trackInventory ?? true,
        categoryId: dto.categoryId || null,
        subcategoryId: dto.subcategoryId || null,
        brandId: dto.brandId || null,
        images: dto.images?.length
          ? { create: this.imageData(dto.images) }
          : undefined,
        variants: dto.variants?.length
          ? { create: dto.variants.map((variant) => this.variantData(variant)) }
          : undefined,
      },
      include: this.include,
    });

    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'products',
      targetId: product.id,
      targetLabel: product.name,
    });

    return this.present(product);
  }

  async update(id: string, dto: UpdateProductDto, audit: AuditLogInput) {
    const existing = await this.ensureExists(id);
    this.validatePrices({
      basePrice: dto.basePrice ?? toNumber(existing.basePrice),
      discountPrice:
        dto.discountPrice !== undefined
          ? dto.discountPrice
          : toNullableNumber(existing.discountPrice),
      costPrice:
        dto.costPrice !== undefined
          ? dto.costPrice
          : toNullableNumber(existing.costPrice),
    });
    const stock =
      dto.variants !== undefined && dto.variants.length > 0
        ? this.resolveStock(dto.stock ?? 0, dto.variants)
        : dto.stock;
    const { status, availability } = this.resolveStatusAndAvailability(
      dto,
      stock,
      dto.trackInventory ?? existing.trackInventory,
    );

    const product = await this.prisma.$transaction(async (tx) => {
      if (dto.images) {
        await tx.productImage.deleteMany({ where: { productId: id } });
      }
      if (dto.variants) {
        await this.syncVariants(tx, id, dto.variants);
      }

      const updated = await tx.product.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          slug:
            dto.slug || dto.name ? toSlug(dto.slug || dto.name!) : undefined,
          sku: dto.sku?.trim(),
          description: dto.description,
          shortDescription: dto.shortDescription,
          seoTitle: dto.seoTitle,
          seoDescription: dto.seoDescription,
          featured: dto.featured,
          status,
          availability,
          basePrice: dto.basePrice,
          discountPrice: dto.discountPrice,
          costPrice: dto.costPrice,
          taxRate: dto.taxRate,
          barcode:
            dto.barcode?.trim() ||
            (dto.barcode === undefined ? undefined : null),
          weightGrams: dto.weightGrams,
          taxClass: dto.taxClass?.trim().toLowerCase() || undefined,
          translations: cleanTranslations(dto.translations, PRODUCT_TEXT),
          stock,
          lowStockThreshold: dto.lowStockThreshold,
          trackInventory: dto.trackInventory,
          categoryId: this.optionalId(dto.categoryId),
          subcategoryId: this.optionalId(dto.subcategoryId),
          brandId: this.optionalId(dto.brandId),
          images: dto.images
            ? { create: this.imageData(dto.images) }
            : undefined,
        },
        include: this.include,
      });

      await this.audit.write(
        {
          ...audit,
          action: 'update',
          module: 'products',
          targetId: updated.id,
          targetLabel: updated.name,
        },
        tx,
      );

      return updated;
    });

    return this.present(product);
  }

  async delete(id: string, audit: AuditLogInput) {
    const product = await this.ensureExists(id);
    await this.prisma.$transaction(async (tx) => {
      await this.detachReferences(tx, [id]);
      await tx.product.delete({ where: { id } });
      await this.audit.write(
        {
          ...audit,
          action: 'delete',
          module: 'products',
          targetId: id,
          targetLabel: product.name,
        },
        tx,
      );
    });
    return bulkResult([id], [id]);
  }

  async bulkDelete(ids: string[], audit: AuditLogInput) {
    const existing = await this.existingIds(ids);
    if (existing.length) {
      await this.prisma.$transaction(async (tx) => {
        await this.detachReferences(tx, existing);
        await tx.product.deleteMany({ where: { id: { in: existing } } });
        await this.audit.write(
          {
            ...audit,
            action: 'delete',
            module: 'products',
            metadata: { ids: existing, count: existing.length },
          },
          tx,
        );
      });
    }
    return bulkResult(ids, existing);
  }

  async bulkStatus(dto: BulkProductStatusDto, audit: AuditLogInput) {
    const existing = await this.existingIds(dto.ids);
    const { status, availability } = this.parseStatus(dto.status);
    if (existing.length) {
      await this.prisma.product.updateMany({
        where: { id: { in: existing } },
        data: { status, ...(availability ? { availability } : {}) },
      });
      await this.audit.write({
        ...audit,
        action: 'update',
        module: 'products',
        metadata: { ids: existing, status: dto.status, count: existing.length },
      });
    }
    return bulkResult(dto.ids, existing);
  }

  async export(query: ProductQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.product.findMany({
      where: this.buildWhere(query),
      include: this.include,
      orderBy: resolveOrderBy(query, SORT_FIELDS),
      take: 5000,
    });
    await this.audit.write({ ...audit, action: 'export', module: 'products' });

    return csvExport(
      `products-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        rows.map((row) => this.present(row)),
        [
          { key: 'id', header: 'ID' },
          { key: 'name', header: 'Name' },
          { key: 'sku', header: 'SKU' },
          { key: 'slug', header: 'Slug' },
          { key: 'status', header: 'Status' },
          { key: 'availability', header: 'Availability' },
          { key: 'basePrice', header: 'Base Price' },
          { key: 'discountPrice', header: 'Discount Price' },
          { key: 'stockQuantity', header: 'Stock' },
          { key: 'lowStockThreshold', header: 'Low Stock Threshold' },
          {
            key: 'category',
            header: 'Category',
            value: (row) => row.category?.name,
          },
          { key: 'brand', header: 'Brand', value: (row) => row.brand?.name },
          { key: 'barcode', header: 'Barcode' },
          { key: 'weightGrams', header: 'Weight Grams' },
          { key: 'taxRate', header: 'Tax Rate' },
          { key: 'featured', header: 'Featured' },
          { key: 'createdAt', header: 'Created At' },
        ],
      ),
    );
  }

  validatePrices(dto: PriceFields) {
    if (
      dto.discountPrice !== undefined &&
      dto.discountPrice !== null &&
      dto.basePrice !== undefined &&
      dto.discountPrice >= dto.basePrice
    ) {
      throw new BadRequestException(
        invalid([t('product.discountNotBelowBase')]),
      );
    }

    if (
      dto.costPrice !== undefined &&
      dto.costPrice !== null &&
      dto.basePrice !== undefined &&
      dto.costPrice > dto.basePrice
    ) {
      throw new BadRequestException(invalid([t('product.costAboveBase')]));
    }
  }

  /** Maps a client status (incl. 'out-of-stock') to stored status/availability. */
  parseStatus(status: string): {
    status: ProductStatus;
    availability?: ProductAvailability;
  } {
    const normalized = status.trim().toUpperCase().replace(/-/g, '_');
    if (normalized === 'OUT_OF_STOCK') {
      return { status: 'ACTIVE', availability: 'OUT_OF_STOCK' };
    }
    return { status: normalized as ProductStatus };
  }

  parseAvailability(availability: string): ProductAvailability {
    const normalized = availability.trim().toUpperCase().replace(/-/g, '_');
    if (normalized === 'BACKORDER') return 'AVAILABLE';
    return normalized as ProductAvailability;
  }

  present(product: any) {
    const status = String(product.status).toLowerCase();
    const outOfStock = product.availability === 'OUT_OF_STOCK';
    const options = (variant: any) =>
      variant.options && typeof variant.options === 'object'
        ? (variant.options as Record<string, unknown>)
        : {};
    return {
      ...product,
      description: product.description ?? '',
      shortDescription: product.shortDescription ?? '',
      seoTitle: product.seoTitle ?? '',
      seoDescription: product.seoDescription ?? '',
      status: status === 'active' && outOfStock ? 'out-of-stock' : status,
      availability:
        product.availability === 'AVAILABLE' ? 'available' : 'unavailable',
      basePrice: toNumber(product.basePrice),
      discountPrice: toNullableNumber(product.discountPrice),
      costPrice: toNullableNumber(product.costPrice),
      taxRate: toNumber(product.taxRate),
      stockQuantity: product.stock,
      images: product.images?.map((image: any) => ({
        ...image,
        alt: image.alt ?? '',
      })),
      variants: product.variants?.map((variant: any) => ({
        ...variant,
        size:
          typeof options(variant).size === 'string'
            ? options(variant).size
            : undefined,
        color:
          typeof options(variant).color === 'string'
            ? options(variant).color
            : undefined,
        price: toNullableNumber(variant.price),
        stockQuantity: variant.stock,
      })),
    };
  }

  private resolveStatusAndAvailability(
    dto: Pick<CreateProductDto, 'status' | 'availability'>,
    stock: number | undefined,
    trackInventory: boolean,
  ): { status?: ProductStatus; availability?: ProductAvailability } {
    const parsed = dto.status ? this.parseStatus(dto.status) : undefined;
    const explicit = dto.availability
      ? this.parseAvailability(dto.availability)
      : undefined;

    let availability: ProductAvailability | undefined;
    if (parsed?.availability) availability = parsed.availability;
    else if (explicit === 'UNAVAILABLE') availability = 'UNAVAILABLE';
    else if (stock !== undefined && trackInventory)
      availability = this.availabilityForStock(stock);
    else availability = explicit;

    return { status: parsed?.status, availability };
  }

  private async ensureExists(id: string) {
    const product = await this.prisma.product.findUnique({ where: { id } });
    if (!product) throw new NotFoundException(err('product.notFound'));
    return product;
  }

  private async existingIds(ids: string[]) {
    const rows = await this.prisma.product.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /**
   * Order items and reviews keep their own snapshot (name/sku, author), so a
   * deleted product is detached from them rather than blocking the delete.
   */
  private async detachReferences(tx: Prisma.TransactionClient, ids: string[]) {
    await tx.orderItem.updateMany({
      where: { productId: { in: ids } },
      data: { productId: null },
    });
    await tx.orderItem.updateMany({
      where: { variant: { productId: { in: ids } } },
      data: { variantId: null },
    });
    await tx.review.updateMany({
      where: { productId: { in: ids } },
      data: { productId: null },
    });
  }

  /**
   * Makes the product's variants match the payload, pairing them by SKU.
   * Existing rows are updated in place: deleting and recreating them would
   * cascade to customers' cart lines, inventory and stock movements, and
   * detach past order items from their variant.
   */
  private async syncVariants(
    tx: Prisma.TransactionClient,
    productId: string,
    variants: ProductVariantDto[],
  ) {
    const existing = await tx.productVariant.findMany({
      where: { productId },
      select: { id: true, sku: true },
    });
    const unmatched = new Map(existing.map((row) => [row.sku, row.id]));
    const changes = variants.map((variant) => {
      const data = this.variantData(variant);
      const id = unmatched.get(data.sku);
      unmatched.delete(data.sku);
      return { id, data };
    });
    if (unmatched.size) {
      await tx.productVariant.deleteMany({
        where: { id: { in: [...unmatched.values()] } },
      });
    }
    for (const { id, data } of changes) {
      if (id) {
        await tx.productVariant.update({
          where: { id },
          data: { ...data, price: data.price ?? null },
        });
      } else {
        await tx.productVariant.create({ data: { ...data, productId } });
      }
    }
  }

  private optionalId(value: string | null | undefined) {
    if (value === undefined) return undefined;
    return value || null;
  }

  private imageData(images: NonNullable<CreateProductDto['images']>) {
    return images.map((image, index) => ({
      url: image.url,
      alt: image.alt,
      position: image.position ?? index,
    }));
  }

  private variantData(variant: ProductVariantDto) {
    const options: Record<string, unknown> = { ...(variant.options ?? {}) };
    if (variant.size !== undefined) options.size = variant.size;
    if (variant.color !== undefined) options.color = variant.color;
    return {
      name: variant.name,
      sku: variant.sku.trim(),
      options: options as Prisma.InputJsonValue,
      price: variant.price,
      stock: variant.stock ?? 0,
      // Not sent = unchanged; clients that don't know barcodes keep them.
      barcode:
        variant.barcode?.trim() ||
        (variant.barcode === undefined ? undefined : null),
    };
  }

  private resolveStock(stock: number, variants?: Array<{ stock?: number }>) {
    if (!variants?.length) return stock;
    return variants.reduce((sum, variant) => sum + (variant.stock ?? 0), 0);
  }

  private availabilityForStock(stock: number): ProductAvailability {
    return stock <= 0 ? 'OUT_OF_STOCK' : 'AVAILABLE';
  }

  private buildWhere(query: ProductQueryDto): Prisma.ProductWhereInput {
    const search = containsInsensitive(query.search);
    const and: Prisma.ProductWhereInput[] = [];

    if (query.status && query.status !== 'all') {
      const parsed = this.parseStatus(query.status);
      and.push({ status: parsed.status });
      if (parsed.availability) and.push({ availability: parsed.availability });
    }
    if (query.availability && query.availability !== 'all') {
      const parsed = this.parseAvailability(query.availability);
      and.push(
        parsed === 'AVAILABLE'
          ? { availability: 'AVAILABLE' }
          : { availability: { in: ['UNAVAILABLE', 'OUT_OF_STOCK'] } },
      );
    }
    if (query.lowStockOnly) {
      and.push({
        stock: { lte: this.prisma.product.fields.lowStockThreshold },
      });
    }

    return {
      categoryId: query.categoryId,
      brandId: query.brandId,
      featured: query.featured,
      AND: and.length ? and : undefined,
      OR: search
        ? [
            { name: search },
            { sku: search },
            { slug: search },
            { description: search },
            { barcode: search },
            {
              variants: {
                some: { OR: [{ sku: search }, { barcode: search }] },
              },
            },
          ]
        : undefined,
    };
  }

  private readonly include = {
    category: true,
    brand: true,
    images: { orderBy: { position: 'asc' as const } },
    variants: { orderBy: { createdAt: 'asc' as const } },
  };
}
