import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { err } from '../common/i18n/translate';
import { toSlug } from '../common/utils/slug';
import { parseCsv } from '../common/utils/parse-csv';
import { applyStockDelta } from '../inventory/stock-ledger';
import { PrismaService } from '../prisma/prisma.service';
import { PRODUCT_STATUSES, type CreateProductDto } from './dto/product.dto';
import { ProductsService } from './products.service';

const MAX_ROWS = 2000;
const UNEXPECTED = 'This row could not be saved.';

export interface RowError {
  /** Line in the file; the header is line 1 (blank lines are not counted). */
  row: number;
  sku: string;
  message: string;
}

class RowProblem extends Error {}

/** "1.234,50", "1234,50" and "1234.50" are all numbers people type. */
const parseNumber = (label: string, value: string, integer = false) => {
  const decimalComma = /,\d{1,2}$/.test(value);
  const text = decimalComma
    ? value.replace(/\./g, '').replace(',', '.')
    : value.replace(/,/g, '');
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < 0)
    throw new RowProblem(`${label}: "${value}" is not a valid number.`);
  if (integer && !Number.isInteger(parsed))
    throw new RowProblem(`${label}: "${value}" must be a whole number.`);
  return parsed;
};

/**
 * Creates and updates products from a CSV, matched by SKU. Rows are
 * independent: a bad row is reported and the rest still go in. Empty cells
 * leave the current value alone. The header names of the product export work.
 */
@Injectable()
export class ProductImportService {
  private readonly logger = new Logger(ProductImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly audit: AuditLogsService,
  ) {}

  async run(content: string, dryRun: boolean, audit: AuditLogInput) {
    const rows = parseCsv(content);
    if (!rows.length || !('sku' in rows[0]))
      throw new BadRequestException(err('import.invalidFile'));
    if (rows.length > MAX_ROWS)
      throw new BadRequestException(
        err('import.tooManyRows', { max: MAX_ROWS }),
      );

    const [categories, brands, existing] = await Promise.all([
      this.prisma.category.findMany({
        select: { id: true, name: true, slug: true },
      }),
      this.prisma.brand.findMany({
        select: { id: true, name: true, slug: true },
      }),
      this.prisma.product.findMany({
        where: { sku: { in: rows.map((row) => row.sku) } },
        select: {
          id: true,
          sku: true,
          stock: true,
          basePrice: true,
          _count: { select: { variants: true } },
        },
      }),
    ]);
    const lookup = (
      list: Array<{ id: string; name: string; slug: string }>,
      label: string,
      value: string,
    ) => {
      const wanted = value.toLowerCase();
      const found = list.find(
        (item) => item.slug === wanted || item.name.toLowerCase() === wanted,
      );
      if (!found) throw new RowProblem(`${label} "${value}" does not exist.`);
      return found.id;
    };
    const bySku = new Map(existing.map((product) => [product.sku, product]));
    const seen = new Set<string>();
    const errors: RowError[] = [];
    let created = 0;
    let updated = 0;

    for (const [index, row] of rows.entries()) {
      const sku = row.sku ?? '';
      try {
        if (!sku) throw new RowProblem('SKU is missing.');
        if (seen.has(sku))
          throw new RowProblem('SKU appears twice in the file.');
        seen.add(sku);
        const current = bySku.get(sku);
        const text = (key: string) => row[key] || undefined;
        const number = (key: string, label: string, integer = false) =>
          row[key] ? parseNumber(label, row[key], integer) : undefined;
        const status = text('status')?.toLowerCase();
        if (status && !PRODUCT_STATUSES.includes(status))
          throw new RowProblem(`Status "${row.status}" is unknown.`);
        const image = text('imageurl');
        if (image && !/^https?:\/\/\S+$/i.test(image))
          throw new RowProblem(
            'Image URL must start with http:// or https://.',
          );
        const dto: Partial<CreateProductDto> = {
          sku,
          name: text('name'),
          description: text('description'),
          shortDescription: text('shortdescription'),
          status: status === 'out-of-stock' ? 'active' : status,
          basePrice:
            number('baseprice', 'Base price') ?? number('price', 'Price'),
          discountPrice: number('discountprice', 'Discount price'),
          costPrice: number('costprice', 'Cost price'),
          taxRate: number('taxrate', 'Tax rate'),
          lowStockThreshold: number(
            'lowstockthreshold',
            'Low stock threshold',
            true,
          ),
          weightGrams: number('weightgrams', 'Weight', true),
          barcode: text('barcode'),
          categoryId: row.category
            ? lookup(categories, 'Category', row.category)
            : undefined,
          brandId: row.brand ? lookup(brands, 'Brand', row.brand) : undefined,
          images: image ? [{ url: image }] : undefined,
        };
        if (dto.taxRate !== undefined && dto.taxRate > 100)
          throw new RowProblem('Tax rate cannot be above 100.');
        const stock = number('stock', 'Stock', true);
        if (!current && !dto.name) throw new RowProblem('Name is missing.');
        if (!current && dto.basePrice === undefined)
          throw new RowProblem('Base price is missing.');
        this.products.validatePrices({
          ...dto,
          basePrice: dto.basePrice ?? Number(current?.basePrice),
        });
        if (dto.barcode) await this.assertBarcodeFree(dto.barcode, current?.id);

        if (!dryRun) {
          const product = current
            ? await this.products.update(current.id, dto, audit)
            : await this.products.create(
                {
                  ...dto,
                  slug: await this.freeSlug(dto.name ?? sku, sku),
                  trackInventory: true,
                  stock: 0,
                } as CreateProductDto,
                audit,
              );
          // Options have their own stock; a product row can't set it.
          const delta =
            stock === undefined || current?._count.variants
              ? 0
              : stock - (current?.stock ?? 0);
          if (delta) {
            await this.prisma.$transaction((tx) =>
              applyStockDelta(tx, {
                productId: product.id,
                delta,
                type: 'ADJUSTMENT',
                reason: 'import',
                actorId: audit.actorId,
              }),
            );
          }
        }
        if (current) updated += 1;
        else created += 1;
      } catch (error) {
        const message = describe(error);
        if (message === UNEXPECTED)
          this.logger.error(
            `Import of ${sku} failed: ${error instanceof Error ? error.stack : String(error)}`,
          );
        errors.push({ row: index + 2, sku, message });
      }
    }
    if (!dryRun) {
      await this.audit.write({
        ...audit,
        action: 'create',
        module: 'products',
        metadata: { import: true, created, updated, failed: errors.length },
      });
    }
    return { dryRun, total: rows.length, created, updated, errors };
  }

  /** Two products may share a name; their addresses must differ. */
  private async freeSlug(name: string, sku: string) {
    const slug = toSlug(name);
    const taken = await this.prisma.product.count({ where: { slug } });
    return taken ? toSlug(`${name} ${sku}`) : slug;
  }

  private async assertBarcodeFree(barcode: string, productId?: string) {
    const taken = await this.prisma.product.findFirst({
      where: { barcode, id: productId ? { not: productId } : undefined },
      select: { sku: true },
    });
    if (taken)
      throw new RowProblem(
        `Barcode ${barcode} already belongs to ${taken.sku}.`,
      );
  }
}

function describe(error: unknown) {
  if (error instanceof RowProblem) return error.message;
  if (error instanceof HttpException) {
    const body = error.getResponse() as { message?: unknown };
    const message = typeof body === 'object' ? body.message : body;
    return Array.isArray(message)
      ? message.join(' ')
      : typeof message === 'string'
        ? message
        : error.message;
  }
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  )
    return 'Another product already uses this name (slug), SKU or barcode.';
  return UNEXPECTED;
}
