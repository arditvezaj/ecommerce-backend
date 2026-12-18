import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ShippingMethod } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { bulkResult } from '../common/utils/bulk';
import { toNumber } from '../common/utils/number';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { PrismaService } from '../prisma/prisma.service';
import { generateUniqueCode, normalizeCode } from '../taxes/code.util';
import {
  CreateShippingMethodDto,
  ShippingMethodQueryDto,
  UpdateShippingMethodDto,
} from './dto/shipping-method.dto';
import { err } from '../common/i18n/translate';

const SORT_FIELDS = {
  name: 'name',
  code: 'code',
  price: 'baseRate',
  baseRate: 'baseRate',
  active: 'active',
  estimatedDays: 'estimatedDays',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
};

@Injectable()
export class ShippingMethodsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list(query: ShippingMethodQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.ShippingMethodWhereInput = {
      active: query.active,
      OR: search
        ? [{ name: search }, { code: search }, { description: search }]
        : undefined,
    };
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.shippingMethod.findMany({
        where,
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.shippingMethod.count({ where }),
    ]);
    return collectionResponse(data.map(presentShipping), totalItems, query);
  }

  async get(id: string) {
    const method = await this.prisma.shippingMethod.findUnique({
      where: { id },
    });
    if (!method) throw new NotFoundException(err('shippingMethod.notFound'));
    return presentShipping(method);
  }

  async create(dto: CreateShippingMethodDto, audit: AuditLogInput) {
    const code = dto.code?.trim()
      ? normalizeCode(dto.code)
      : await generateUniqueCode(
          [dto.name],
          async (candidate) =>
            Boolean(
              await this.prisma.shippingMethod.findUnique({
                where: { code: candidate },
              }),
            ),
          'SHIPPING',
        );
    const method = await this.prisma.shippingMethod.create({
      data: {
        name: dto.name.trim(),
        code,
        active: dto.active,
        baseRate: dto.baseRate,
        estimatedDays: dto.estimatedDays,
        description: dto.description,
        rules: (dto.rules ?? {}) as Prisma.InputJsonValue,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'shipping',
      targetId: method.id,
      targetLabel: method.code,
    });
    return presentShipping(method);
  }

  async update(id: string, dto: UpdateShippingMethodDto, audit: AuditLogInput) {
    const method = await this.prisma.shippingMethod.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        code: dto.code?.trim() ? normalizeCode(dto.code) : undefined,
        active: dto.active,
        baseRate: dto.baseRate,
        estimatedDays: dto.estimatedDays,
        description: dto.description,
        rules: dto.rules as Prisma.InputJsonValue | undefined,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'shipping',
      targetId: method.id,
      targetLabel: method.code,
    });
    return presentShipping(method);
  }

  async delete(id: string, audit: AuditLogInput) {
    const method = await this.prisma.shippingMethod.delete({ where: { id } });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'shipping',
      targetId: id,
      targetLabel: method.code,
    });
    return bulkResult([id], [id]);
  }
}

export const presentShipping = (method: ShippingMethod) => ({
  ...method,
  baseRate: toNumber(method.baseRate),
  price: toNumber(method.baseRate),
  estimatedDays: method.estimatedDays ?? '',
});
