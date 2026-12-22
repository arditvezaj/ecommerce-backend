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
import {
  CategoryQueryDto,
  CreateCategoryDto,
  UpdateCategoryDto,
} from './dto/category.dto';
import { cleanTranslations } from '../common/i18n/clean-translations';
import { CATEGORY_TEXT } from '../common/i18n/localize';
import { err } from '../common/i18n/translate';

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
      active: query.active,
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
      this.prisma.category.count({ where }),
    ]);
    return collectionResponse(
      data.map((row) => this.present(row)),
      totalItems,
      query,
    );
  }

  async get(id: string) {
    const category = await this.prisma.category.findUnique({
      where: { id },
      include: {
        parent: true,
        children: { orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }] },
        _count: { select: { products: true, children: true } },
      },
    });
    if (!category) throw new NotFoundException(err('category.notFound'));
    return this.present(category);
  }

  present<T extends { description: string | null }>(category: T) {
    return { ...category, description: category.description ?? '' };
  }

  async create(dto: CreateCategoryDto, audit: AuditLogInput) {
    const category = await this.prisma.category.create({
      data: {
        name: dto.name.trim(),
        slug: toSlug(dto.slug || dto.name),
        description: dto.description,
        imageUrl: dto.imageUrl,
        parentId: dto.parentId,
        active: dto.active ?? true,
        displayOrder: dto.displayOrder ?? 0,
        translations: cleanTranslations(dto.translations, CATEGORY_TEXT),
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'categories',
      targetId: category.id,
      targetLabel: category.name,
    });
    return this.present(category);
  }

  async update(id: string, dto: UpdateCategoryDto, audit: AuditLogInput) {
    if (dto.parentId && dto.parentId === id) {
      throw new ConflictException(err('category.ownParent'));
    }
    if (dto.parentId) await this.assertNoCycle(id, dto.parentId);
    const category = await this.prisma.category.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        slug: dto.slug || dto.name ? toSlug(dto.slug || dto.name!) : undefined,
        description: dto.description,
        imageUrl: dto.imageUrl,
        parentId: dto.parentId,
        active: dto.active,
        displayOrder: dto.displayOrder,
        translations: cleanTranslations(dto.translations, CATEGORY_TEXT),
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'categories',
      targetId: category.id,
      targetLabel: category.name,
    });
    return this.present(category);
  }

  /** A loop of parents would drop the whole branch from the store's tree. */
  private async assertNoCycle(id: string, parentId: string) {
    const seen = new Set<string>();
    let current: string | null = parentId;
    while (current && !seen.has(current)) {
      if (current === id) {
        throw new ConflictException(err('category.underDescendant'));
      }
      seen.add(current);
      const row: { parentId: string | null } | null =
        await this.prisma.category.findUnique({
          where: { id: current },
          select: { parentId: true },
        });
      current = row?.parentId ?? null;
    }
  }

  async delete(id: string, force: boolean, audit: AuditLogInput) {
    const category = await this.prisma.category.findUnique({ where: { id } });
    if (!category) throw new NotFoundException(err('category.notFound'));

    const referenced = await this.prisma.product.count({
      where: { categoryId: id },
    });
    if (referenced > 0 && !force) {
      throw new ConflictException(err('category.inUse'));
    }

    await this.prisma.$transaction(async (tx) => {
      if (force) {
        await tx.product.updateMany({
          where: { categoryId: id },
          data: { categoryId: null },
        });
      }
      // Child categories move up to the deleted category's parent.
      await tx.category.updateMany({
        where: { parentId: id },
        data: { parentId: category.parentId },
      });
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

    return bulkResult([id], [id]);
  }
}
