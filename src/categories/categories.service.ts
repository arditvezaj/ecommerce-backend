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
import {
  CategoryQueryDto,
  CreateCategoryDto,
  UpdateCategoryDto,
} from './dto/category.dto';

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list(query: CategoryQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.CategoryWhereInput = {
      parentId: query.parentId,
      OR: search
        ? [{ name: search }, { slug: search }, { description: search }]
        : undefined,
    };
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.category.findMany({
        where,
        include: {
          parent: true,
          _count: { select: { products: true, children: true } },
        },
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
        ...toSkipTake(query),
      }),
      this.prisma.category.count({ where }),
    ]);
    return collectionResponse(data, totalItems, query);
  }

  async create(dto: CreateCategoryDto, audit: AuditLogInput) {
    const category = await this.prisma.category.create({
      data: {
        name: dto.name.trim(),
        slug: toSlug(dto.slug ?? dto.name),
        description: dto.description,
        imageUrl: dto.imageUrl,
        parentId: dto.parentId,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'categories',
      targetId: category.id,
      targetLabel: category.name,
    });
    return category;
  }

  async update(id: string, dto: UpdateCategoryDto, audit: AuditLogInput) {
    const category = await this.prisma.category.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        slug: dto.slug || dto.name ? toSlug(dto.slug ?? dto.name!) : undefined,
        description: dto.description,
        imageUrl: dto.imageUrl,
        parentId: dto.parentId,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'categories',
      targetId: category.id,
      targetLabel: category.name,
    });
    return category;
  }

  async delete(id: string, force: boolean, audit: AuditLogInput) {
    const category = await this.prisma.category.findUnique({ where: { id } });
    if (!category) throw new NotFoundException('Category not found.');

    const referenced = await this.prisma.product.count({
      where: { categoryId: id },
    });
    if (referenced > 0 && !force) {
      throw new ConflictException(
        'Category is referenced by products. Pass force=true to detach products before deletion.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      if (force) {
        await tx.product.updateMany({
          where: { categoryId: id },
          data: { categoryId: null },
        });
      }
      await tx.category.delete({ where: { id } });
      await this.audit.write(
        {
          ...audit,
          action: 'delete',
          module: 'categories',
          targetId: id,
          targetLabel: category.name,
          metadata: { force, detachedProducts: force ? referenced : 0 },
        },
        tx,
      );
    });

    return { success: true };
  }
}
