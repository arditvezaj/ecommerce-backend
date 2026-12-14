import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { toSlug } from '../common/utils/slug';
import { resolveOrderBy } from '../common/utils/sort';
import { bulkResult } from '../common/utils/bulk';
import { PrismaService } from '../prisma/prisma.service';
import { BrandQueryDto, CreateBrandDto, UpdateBrandDto } from './dto/brand.dto';

@Injectable()
export class BrandsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list(query: BrandQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.BrandWhereInput = {
      active: query.active,
      OR: search
        ? [{ name: search }, { slug: search }, { description: search }]
        : undefined,
    };
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.brand.findMany({
        where,
        include: { _count: { select: { products: true } } },
        orderBy: query.sortField
          ? resolveOrderBy(
              query,
              {
                name: 'name',
                slug: 'slug',
                active: 'active',
                displayOrder: 'displayOrder',
                updatedAt: 'updatedAt',
                createdAt: 'createdAt',
              },
              'displayOrder',
            )
          : [{ displayOrder: 'asc' }, { name: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.brand.count({ where }),
    ]);
    return collectionResponse(
      data.map((row) => this.present(row)),
      totalItems,
      query,
    );
  }

  async get(id: string) {
    const brand = await this.prisma.brand.findUnique({
      where: { id },
      include: { _count: { select: { products: true } } },
    });
    if (!brand) throw new NotFoundException('Brand not found.');
    return this.present(brand);
  }

  present<T extends { description: string | null }>(brand: T) {
    return { ...brand, description: brand.description ?? '' };
  }

  async create(dto: CreateBrandDto, audit: AuditLogInput) {
    const brand = await this.prisma.brand.create({
      data: {
        name: dto.name.trim(),
        slug: toSlug(dto.slug || dto.name),
        description: dto.description,
        logoUrl: dto.logoUrl,
        active: dto.active ?? true,
        displayOrder: dto.displayOrder ?? 0,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'brands',
      targetId: brand.id,
      targetLabel: brand.name,
    });
    return this.present(brand);
  }

  async update(id: string, dto: UpdateBrandDto, audit: AuditLogInput) {
    const brand = await this.prisma.brand.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        slug: dto.slug || dto.name ? toSlug(dto.slug || dto.name!) : undefined,
        description: dto.description,
        logoUrl: dto.logoUrl,
        active: dto.active,
        displayOrder: dto.displayOrder,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'brands',
      targetId: brand.id,
      targetLabel: brand.name,
    });
    return this.present(brand);
  }

  async delete(id: string, force: boolean, audit: AuditLogInput) {
    const brand = await this.prisma.brand.findUnique({ where: { id } });
    if (!brand) throw new NotFoundException('Brand not found.');
    const referenced = await this.prisma.product.count({
      where: { brandId: id },
    });
    if (referenced > 0 && !force) {
      throw new ConflictException(
        'Brand is referenced by products. Pass force=true to detach products before deletion.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      if (force) {
        await tx.product.updateMany({
          where: { brandId: id },
          data: { brandId: null },
        });
      }
      await tx.brand.delete({ where: { id } });
      await this.audit.write(
        {
          ...audit,
          action: 'delete',
          module: 'brands',
          targetId: id,
          targetLabel: brand.name,
          metadata: { force, detachedProducts: force ? referenced : 0 },
        },
        tx,
      );
    });
    return bulkResult([id], [id]);
  }
}
