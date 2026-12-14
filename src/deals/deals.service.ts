import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { csvExport, toCsv } from '../common/utils/csv';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { PrismaService } from '../prisma/prisma.service';
import {
  BulkDealActiveDto,
  CreateDealDto,
  DealQueryDto,
  UpdateDealDto,
} from './dto/deal.dto';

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
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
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

  async create(dto: CreateDealDto, audit: AuditLogInput) {
    this.validate(dto);
    const deal = await this.prisma.coupon.create({ data: this.data(dto) });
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
    this.validate(dto);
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
    return { success: true };
  }

  async bulkDelete(ids: string[], audit: AuditLogInput) {
    const result = await this.prisma.coupon.deleteMany({
      where: { id: { in: ids } },
    });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'coupons',
      metadata: { ids, count: result.count },
    });
    return { success: true, count: result.count };
  }

  async bulkActive(dto: BulkDealActiveDto, audit: AuditLogInput) {
    const result = await this.prisma.coupon.updateMany({
      where: { id: { in: dto.ids } },
      data: { active: dto.active },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'coupons',
      metadata: { ids: dto.ids, active: dto.active, count: result.count },
    });
    return { success: true, count: result.count };
  }

  async export(query: DealQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.coupon.findMany({
      where: this.where(query),
      take: 5000,
      orderBy: { createdAt: 'desc' },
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
          { key: 'active', header: 'Active' },
          { key: 'usageCount', header: 'Usage Count' },
        ],
      ),
    );
  }

  private validate(dto: Partial<CreateDealDto>) {
    const type = dto.type?.toUpperCase();
    if (type === 'PERCENTAGE' && dto.value !== undefined && dto.value > 100) {
      throw new BadRequestException('Percentage deals cannot exceed 100%.');
    }
  }

  private data(dto: Partial<CreateDealDto>): Prisma.CouponUncheckedCreateInput {
    return {
      code: dto.code?.trim().toUpperCase(),
      name: dto.name?.trim(),
      type: dto.type?.toUpperCase() as any,
      value: dto.value,
      active: dto.active,
      startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
      endsAt: dto.endsAt ? new Date(dto.endsAt) : undefined,
      usageLimit: dto.usageLimit,
    } as Prisma.CouponUncheckedCreateInput;
  }

  private where(query: DealQueryDto): Prisma.CouponWhereInput {
    const search = containsInsensitive(query.search);
    return {
      active: query.active,
      type: query.type?.toUpperCase() as any,
      OR: search ? [{ code: search }, { name: search }] : undefined,
    };
  }

  private present(deal: any) {
    return {
      ...deal,
      type: String(deal.type).toLowerCase(),
      value: Number(deal.value),
    };
  }
}
