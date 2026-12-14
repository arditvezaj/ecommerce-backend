import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { csvExport, toCsv } from '../common/utils/csv';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { toSlug } from '../common/utils/slug';
import { PrismaService } from '../prisma/prisma.service';
import {
  BulkProductStatusDto,
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
} from './dto/product.dto';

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
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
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

  async create(dto: CreateProductDto, audit: AuditLogInput) {
    this.validatePrices(dto);
    const stock = this.resolveStock(dto.stock ?? 0, dto.variants);
    const product = await this.prisma.product.create({
      data: {
        name: dto.name.trim(),
        slug: toSlug(dto.slug ?? dto.name),
        sku: dto.sku.trim(),
        description: dto.description,
        status: this.toProductStatus(dto.status),
        availability: this.availabilityForStock(stock),
        basePrice: dto.basePrice,
        discountPrice: dto.discountPrice,
        costPrice: dto.costPrice,
        stock,
        trackInventory: dto.trackInventory ?? true,
        categoryId: dto.categoryId,
        brandId: dto.brandId,
        images: dto.images?.length
          ? {
              create: dto.images.map((image, index) => ({
                url: image.url,
                alt: image.alt,
                position: image.position ?? index,
              })),
            }
          : undefined,
        variants: dto.variants?.length
          ? {
              create: dto.variants.map((variant) => ({
                name: variant.name,
                sku: variant.sku.trim(),
                options: (variant.options ?? {}) as Prisma.InputJsonValue,
                price: variant.price,
                stock: variant.stock ?? 0,
              })),
            }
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
    await this.ensureExists(id);
    this.validatePrices(dto);
    const stock =
      dto.variants !== undefined
        ? this.resolveStock(dto.stock ?? 0, dto.variants)
        : dto.stock;

    const product = await this.prisma.$transaction(async (tx) => {
      if (dto.images) {
        await tx.productImage.deleteMany({ where: { productId: id } });
      }
      if (dto.variants) {
        await tx.productVariant.deleteMany({ where: { productId: id } });
      }

      const updated = await tx.product.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          slug:
            dto.slug || dto.name ? toSlug(dto.slug ?? dto.name!) : undefined,
          sku: dto.sku?.trim(),
          description: dto.description,
          status: dto.status ? this.toProductStatus(dto.status) : undefined,
          availability:
            stock !== undefined ? this.availabilityForStock(stock) : undefined,
          basePrice: dto.basePrice,
          discountPrice: dto.discountPrice,
          costPrice: dto.costPrice,
          stock,
          trackInventory: dto.trackInventory,
          categoryId: dto.categoryId,
          brandId: dto.brandId,
          images: dto.images
            ? {
                create: dto.images.map((image, index) => ({
                  url: image.url,
                  alt: image.alt,
                  position: image.position ?? index,
                })),
              }
            : undefined,
          variants: dto.variants
            ? {
                create: dto.variants.map((variant) => ({
                  name: variant.name,
                  sku: variant.sku.trim(),
                  options: (variant.options ?? {}) as Prisma.InputJsonValue,
                  price: variant.price,
                  stock: variant.stock ?? 0,
                })),
              }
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
    await this.prisma.product.delete({ where: { id } });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'products',
      targetId: id,
      targetLabel: product.name,
    });
    return { success: true };
  }

  async bulkDelete(ids: string[], audit: AuditLogInput) {
    const result = await this.prisma.product.deleteMany({
      where: { id: { in: ids } },
    });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'products',
      metadata: { ids, count: result.count },
    });
    return { success: true, count: result.count };
  }

  async bulkStatus(dto: BulkProductStatusDto, audit: AuditLogInput) {
    const result = await this.prisma.product.updateMany({
      where: { id: { in: dto.ids } },
      data: { status: this.toProductStatus(dto.status) },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'products',
      metadata: { ids: dto.ids, status: dto.status, count: result.count },
    });
    return { success: true, count: result.count };
  }

  async export(query: ProductQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.product.findMany({
      where: this.buildWhere(query),
      include: this.include,
      orderBy: { createdAt: 'desc' },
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
          { key: 'stock', header: 'Stock' },
          { key: 'createdAt', header: 'Created At' },
        ],
      ),
    );
  }

  validatePrices(
    dto: Partial<
      Pick<CreateProductDto, 'basePrice' | 'discountPrice' | 'costPrice'>
    >,
  ) {
    if (
      dto.discountPrice !== undefined &&
      dto.basePrice !== undefined &&
      dto.discountPrice >= dto.basePrice
    ) {
      throw new BadRequestException({
        message: 'Validation failed.',
        issues: ['discountPrice must be less than basePrice.'],
      });
    }

    if (
      dto.costPrice !== undefined &&
      dto.basePrice !== undefined &&
      dto.costPrice > dto.basePrice
    ) {
      throw new BadRequestException({
        message: 'Validation failed.',
        issues: ['costPrice must be less than or equal to basePrice.'],
      });
    }
  }

  private async ensureExists(id: string) {
    const product = await this.prisma.product.findUnique({ where: { id } });
    if (!product) throw new NotFoundException('Product not found.');
    return product;
  }

  private resolveStock(stock: number, variants?: Array<{ stock?: number }>) {
    if (!variants?.length) return stock;
    return variants.reduce((sum, variant) => sum + (variant.stock ?? 0), 0);
  }

  private availabilityForStock(stock: number) {
    return stock <= 0 ? 'OUT_OF_STOCK' : 'AVAILABLE';
  }

  private toProductStatus(status?: string) {
    return (status ?? 'DRAFT').toUpperCase() as 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  }

  private buildWhere(query: ProductQueryDto): Prisma.ProductWhereInput {
    const search = containsInsensitive(query.search);
    return {
      status: query.status?.toUpperCase() as Prisma.EnumProductStatusFilter,
      availability:
        query.availability?.toUpperCase() as Prisma.EnumProductAvailabilityFilter,
      categoryId: query.categoryId,
      brandId: query.brandId,
      OR: search
        ? [
            { name: search },
            { sku: search },
            { slug: search },
            { description: search },
          ]
        : undefined,
    };
  }

  private present(product: any) {
    return {
      ...product,
      status: String(product.status).toLowerCase(),
      availability: String(product.availability).toLowerCase(),
      basePrice: Number(product.basePrice),
      discountPrice:
        product.discountPrice === null || product.discountPrice === undefined
          ? null
          : Number(product.discountPrice),
      costPrice:
        product.costPrice === null || product.costPrice === undefined
          ? null
          : Number(product.costPrice),
      variants: product.variants?.map((variant: any) => ({
        ...variant,
        price:
          variant.price === null || variant.price === undefined
            ? null
            : Number(variant.price),
      })),
    };
  }

  private readonly include = {
    category: true,
    brand: true,
    images: { orderBy: { position: 'asc' as const } },
    variants: true,
  };
}
