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
      OR: search
        ? [{ name: search }, { slug: search }, { description: search }]
        : undefined,
    };
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.brand.findMany({
        where,
        include: { _count: { select: { products: true } } },
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
        ...toSkipTake(query),
      }),
      this.prisma.brand.count({ where }),
    ]);
    return collectionResponse(data, totalItems, query);
  }

  async create(dto: CreateBrandDto, audit: AuditLogInput) {
    const brand = await this.prisma.brand.create({
      data: {
        name: dto.name.trim(),
        slug: toSlug(dto.slug ?? dto.name),
        description: dto.description,
        logoUrl: dto.logoUrl,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'brands',
      targetId: brand.id,
      targetLabel: brand.name,
    });
    return brand;
  }

  async update(id: string, dto: UpdateBrandDto, audit: AuditLogInput) {
    const brand = await this.prisma.brand.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        slug: dto.slug || dto.name ? toSlug(dto.slug ?? dto.name!) : undefined,
        description: dto.description,
        logoUrl: dto.logoUrl,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'brands',
      targetId: brand.id,
      targetLabel: brand.name,
    });
    return brand;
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
    return { success: true };
  }
}
