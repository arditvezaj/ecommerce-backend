import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateShippingMethodDto,
  ShippingMethodQueryDto,
  UpdateShippingMethodDto,
} from './dto/shipping-method.dto';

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
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
        ...toSkipTake(query),
      }),
      this.prisma.shippingMethod.count({ where }),
    ]);
    return collectionResponse(
      data.map((row) => ({ ...row, baseRate: Number(row.baseRate) })),
      totalItems,
      query,
    );
  }
  async create(dto: CreateShippingMethodDto, audit: AuditLogInput) {
    const method = await this.prisma.shippingMethod.create({
      data: {
        ...dto,
        code: dto.code.trim().toUpperCase(),
        name: dto.name.trim(),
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
    return { ...method, baseRate: Number(method.baseRate) };
  }
  async update(id: string, dto: UpdateShippingMethodDto, audit: AuditLogInput) {
    const method = await this.prisma.shippingMethod.update({
      where: { id },
      data: {
        ...dto,
        rules: dto.rules as Prisma.InputJsonValue | undefined,
        code: dto.code?.trim().toUpperCase(),
        name: dto.name?.trim(),
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'shipping',
      targetId: method.id,
      targetLabel: method.code,
    });
    return { ...method, baseRate: Number(method.baseRate) };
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
    return { success: true };
  }
}
