import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Coupon, type CouponType } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { bulkResult } from '../common/utils/bulk';
import { csvExport, toCsv } from '../common/utils/csv';
import { toNullableNumber, toNumber } from '../common/utils/number';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { PrismaService } from '../prisma/prisma.service';
import {
  BulkDealActiveDto,
  CreateDealDto,
  DealQueryDto,
  UpdateDealDto,
} from './dto/deal.dto';
import { err } from '../common/i18n/translate';

const SORT_FIELDS = {
  name: 'name',
  code: 'code',
  type: 'type',
  value: 'value',
  active: 'active',
  usageCount: 'usageCount',
  startsAt: 'startsAt',
  endsAt: 'endsAt',
  updatedAt: 'updatedAt',
  createdAt: 'createdAt',
};

@Injectable()
export class DealsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list(query: DealQueryDto) {
    const where = this.where(query);
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.coupon.findMany({
        where,
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.coupon.count({ where }),
    ]);
    return collectionResponse(
      rows.map((row) => this.present(row)),
      totalItems,
      query,
    );
  }

  async get(id: string) {
    const deal = await this.prisma.coupon.findUnique({ where: { id } });
    if (!deal) throw new NotFoundException(err('deal.notFound'));
    return this.present(deal);
  }

  async create(dto: CreateDealDto, audit: AuditLogInput) {
    this.validate(dto);
    const deal = await this.prisma.coupon.create({
      data: this.data(dto) as Prisma.CouponUncheckedCreateInput,
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'coupons',
      targetId: deal.id,
      targetLabel: deal.code,
    });
    return this.present(deal);
  }

  async update(id: string, dto: UpdateDealDto, audit: AuditLogInput) {
    const existing = await this.prisma.coupon.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(err('deal.notFound'));
    this.validate(dto, existing);
    const deal = await this.prisma.coupon.update({
      where: { id },
      data: this.data(dto),
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'coupons',
      targetId: deal.id,
      targetLabel: deal.code,
    });
    return this.present(deal);
  }

  async delete(id: string, audit: AuditLogInput) {
    const deal = await this.prisma.coupon.delete({ where: { id } });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'coupons',
      targetId: id,
      targetLabel: deal.code,
    });
    return bulkResult([id], [id]);
  }

  async bulkDelete(ids: string[], audit: AuditLogInput) {
    const existing = await this.existingIds(ids);
    if (existing.length) {
      await this.prisma.coupon.deleteMany({ where: { id: { in: existing } } });
      await this.audit.write({
        ...audit,
        action: 'delete',
        module: 'coupons',
        metadata: { ids: existing, count: existing.length },
      });
    }
    return bulkResult(ids, existing);
  }

  async bulkActive(dto: BulkDealActiveDto, audit: AuditLogInput) {
    const existing = await this.existingIds(dto.ids);
    if (existing.length) {
      await this.prisma.coupon.updateMany({
        where: { id: { in: existing } },
        data: { active: dto.active },
      });
      await this.audit.write({
        ...audit,
        action: 'update',
        module: 'coupons',
        metadata: { ids: existing, active: dto.active, count: existing.length },
      });
    }
    return bulkResult(dto.ids, existing);
  }

  async export(query: DealQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.coupon.findMany({
      where: this.where(query),
      take: 5000,
      orderBy: resolveOrderBy(query, SORT_FIELDS),
    });
    await this.audit.write({ ...audit, action: 'export', module: 'coupons' });
    return csvExport(
      `deals-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        rows.map((row) => this.present(row)),
        [
          { key: 'code', header: 'Code' },
          { key: 'name', header: 'Name' },
          { key: 'type', header: 'Type' },
          { key: 'value', header: 'Value' },
          { key: 'minimumOrderValue', header: 'Minimum Order Value' },
          { key: 'active', header: 'Active' },
          { key: 'usageCount', header: 'Usage Count' },
          { key: 'usageLimit', header: 'Usage Limit' },
          { key: 'startsAt', header: 'Starts At' },
          { key: 'endsAt', header: 'Ends At' },
        ],
      ),
    );
  }

  /** Maps client deal types ('fixed', 'fixed_amount', ...) to the stored enum. */
  toCouponType(type: string): CouponType {
    const normalized = type.trim().toUpperCase();
    return (normalized === 'FIXED' ? 'FIXED_AMOUNT' : normalized) as CouponType;
  }

  present(deal: Coupon) {
    const type =
      deal.type === 'FIXED_AMOUNT' ? 'fixed' : String(deal.type).toLowerCase();
    return {
      ...deal,
      description: deal.description ?? '',
      type,
      value: toNumber(deal.value),
      minimumOrderValue: toNullableNumber(deal.minimumOrderValue),
    };
  }

  private validate(dto: Partial<CreateDealDto>, existing?: Coupon) {
    const type = dto.type ? this.toCouponType(dto.type) : existing?.type;
    const value =
      dto.value !== undefined
        ? dto.value
        : existing
          ? toNumber(existing.value)
          : undefined;
    if (type === 'PERCENTAGE' && value !== undefined && value > 100) {
      throw new BadRequestException(err('deal.percentageTooHigh'));
    }

    const startsAt =
      dto.startsAt !== undefined ? dto.startsAt : existing?.startsAt;
    const endsAt = dto.endsAt !== undefined ? dto.endsAt : existing?.endsAt;
    if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) {
      throw new BadRequestException(err('deal.endsBeforeStart'));
    }
  }

  private async existingIds(ids: string[]) {
    const rows = await this.prisma.coupon.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  private data(dto: Partial<CreateDealDto>): Prisma.CouponUncheckedUpdateInput {
    const date = (value: string | null | undefined) =>
      value === undefined ? undefined : value === null ? null : new Date(value);
    return {
      code: dto.code?.trim().toUpperCase(),
      name: dto.name?.trim(),
      description: dto.description,
      type: dto.type ? this.toCouponType(dto.type) : undefined,
      value: dto.value,
      minimumOrderValue: dto.minimumOrderValue,
      active: dto.active,
      startsAt: date(dto.startsAt),
      endsAt: date(dto.endsAt),
      usageLimit: dto.usageLimit,
      perCustomerLimit: dto.perCustomerLimit,
      firstOrderOnly: dto.firstOrderOnly,
      productIds: dto.productIds,
      categoryIds: dto.categoryIds,
    };
  }

  private where(query: DealQueryDto): Prisma.CouponWhereInput {
    const search = containsInsensitive(query.search);
    return {
      active: query.active,
      type:
        query.type && query.type !== 'all'
          ? this.toCouponType(query.type)
          : undefined,
      OR: search
        ? [{ code: search }, { name: search }, { description: search }]
        : undefined,
    };
  }
}
