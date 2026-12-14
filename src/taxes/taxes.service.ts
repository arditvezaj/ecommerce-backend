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
import { CreateTaxDto, TaxQueryDto, UpdateTaxDto } from './dto/tax.dto';

@Injectable()
export class TaxesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list(query: TaxQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.TaxRuleWhereInput = {
      active: query.active,
      OR: search
        ? [
            { name: search },
            { code: search },
            { country: search },
            { region: search },
          ]
        : undefined,
    };
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.taxRule.findMany({
        where,
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
        ...toSkipTake(query),
      }),
      this.prisma.taxRule.count({ where }),
    ]);
    return collectionResponse(
      data.map((row) => ({ ...row, rate: Number(row.rate) })),
      totalItems,
      query,
    );
  }

  async create(dto: CreateTaxDto, audit: AuditLogInput) {
    const tax = await this.prisma.taxRule.create({
      data: {
        ...dto,
        code: dto.code.trim().toUpperCase(),
        name: dto.name.trim(),
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'taxes',
      targetId: tax.id,
      targetLabel: tax.code,
    });
    return { ...tax, rate: Number(tax.rate) };
  }

  async update(id: string, dto: UpdateTaxDto, audit: AuditLogInput) {
    const tax = await this.prisma.taxRule.update({
      where: { id },
      data: {
        ...dto,
        code: dto.code?.trim().toUpperCase(),
        name: dto.name?.trim(),
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'taxes',
      targetId: tax.id,
      targetLabel: tax.code,
    });
    return { ...tax, rate: Number(tax.rate) };
  }

  async delete(id: string, audit: AuditLogInput) {
    const tax = await this.prisma.taxRule.delete({ where: { id } });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'taxes',
      targetId: id,
      targetLabel: tax.code,
    });
    return { success: true };
  }
}
