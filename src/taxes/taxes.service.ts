import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TaxRule } from '@prisma/client';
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
import { generateUniqueCode, normalizeCode } from './code.util';
import { CreateTaxDto, TaxQueryDto, UpdateTaxDto } from './dto/tax.dto';
import { err } from '../common/i18n/translate';

const SORT_FIELDS = {
  name: 'name',
  code: 'code',
  rate: 'rate',
  region: 'region',
  country: 'country',
  active: 'active',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
};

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
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.taxRule.count({ where }),
    ]);
    return collectionResponse(data.map(presentTax), totalItems, query);
  }

  async get(id: string) {
    const tax = await this.prisma.taxRule.findUnique({ where: { id } });
    if (!tax) throw new NotFoundException(err('taxRule.notFound'));
    return presentTax(tax);
  }

  async create(dto: CreateTaxDto, audit: AuditLogInput) {
    const code = dto.code?.trim()
      ? normalizeCode(dto.code)
      : await generateUniqueCode(
          [dto.name, dto.region],
          async (candidate) =>
            Boolean(
              await this.prisma.taxRule.findUnique({
                where: { code: candidate },
              }),
            ),
          'TAX',
        );
    const tax = await this.prisma.taxRule.create({
      data: {
        name: dto.name.trim(),
        code,
        rate: dto.rate,
        country: dto.country,
        region: dto.region,
        taxClass: dto.taxClass?.trim().toLowerCase() || undefined,
        active: dto.active,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'taxes',
      targetId: tax.id,
      targetLabel: tax.code,
    });
    return presentTax(tax);
  }

  async update(id: string, dto: UpdateTaxDto, audit: AuditLogInput) {
    const tax = await this.prisma.taxRule.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        code: dto.code?.trim() ? normalizeCode(dto.code) : undefined,
        rate: dto.rate,
        country: dto.country,
        region: dto.region,
        taxClass: dto.taxClass?.trim().toLowerCase() || undefined,
        active: dto.active,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'taxes',
      targetId: tax.id,
      targetLabel: tax.code,
    });
    return presentTax(tax);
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
    return bulkResult([id], [id]);
  }
}

export const presentTax = (tax: TaxRule) => ({
  ...tax,
  rate: toNumber(tax.rate),
  region: tax.region ?? '',
});
