import { Injectable } from '@nestjs/common';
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
  BulkReviewStatusDto,
  CreateReviewDto,
  ReviewQueryDto,
  ReviewStatusDto,
  UpdateReviewDto,
} from './dto/review.dto';

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list(query: ReviewQueryDto) {
    const where = this.where(query);
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.review.findMany({
        where,
        include: { product: true },
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
        ...toSkipTake(query),
      }),
      this.prisma.review.count({ where }),
    ]);
    return collectionResponse(
      rows.map((row) => this.present(row)),
      totalItems,
      query,
    );
  }

  async create(dto: CreateReviewDto, audit: AuditLogInput) {
    const review = await this.prisma.review.create({
      data: this.data(dto),
      include: { product: true },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'reviews',
      targetId: review.id,
      targetLabel: review.title ?? review.customerName,
    });
    return this.present(review);
  }

  async update(id: string, dto: UpdateReviewDto, audit: AuditLogInput) {
    const review = await this.prisma.review.update({
      where: { id },
      data: this.data(dto),
      include: { product: true },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'reviews',
      targetId: review.id,
      targetLabel: review.title ?? review.customerName,
    });
    return this.present(review);
  }

  async delete(id: string, audit: AuditLogInput) {
    const review = await this.prisma.review.delete({ where: { id } });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'reviews',
      targetId: id,
      targetLabel: review.title ?? review.customerName,
    });
    return { success: true };
  }

  async status(
    id: string,
    dto: ReviewStatusDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const status = dto.status.toUpperCase();
    const review = await this.prisma.review.update({
      where: { id },
      data: {
        status: status as any,
        moderatedById: actorId,
        moderatedAt: new Date(),
      },
      include: { product: true },
    });
    await this.audit.write({
      ...audit,
      action: status === 'APPROVED' ? 'approve' : 'update',
      module: 'reviews',
      targetId: id,
      targetLabel: review.title ?? review.customerName,
      metadata: { status },
    });
    return this.present(review);
  }

  async bulkStatus(
    dto: BulkReviewStatusDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const status = dto.status.toUpperCase();
    const result = await this.prisma.review.updateMany({
      where: { id: { in: dto.ids } },
      data: {
        status: status as any,
        moderatedById: actorId,
        moderatedAt: new Date(),
      },
    });
    await this.audit.write({
      ...audit,
      action: status === 'APPROVED' ? 'approve' : 'update',
      module: 'reviews',
      metadata: { ids: dto.ids, status, count: result.count },
    });
    return { success: true, count: result.count };
  }

  async bulkDelete(ids: string[], audit: AuditLogInput) {
    const result = await this.prisma.review.deleteMany({
      where: { id: { in: ids } },
    });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'reviews',
      metadata: { ids, count: result.count },
    });
    return { success: true, count: result.count };
  }

  async export(query: ReviewQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.review.findMany({
      where: this.where(query),
      include: { product: true },
      take: 5000,
      orderBy: { createdAt: 'desc' },
    });
    await this.audit.write({ ...audit, action: 'export', module: 'reviews' });
    return csvExport(
      `reviews-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        rows.map((row) => this.present(row)),
        [
          { key: 'customerName', header: 'Customer' },
          { key: 'productName', header: 'Product' },
          { key: 'rating', header: 'Rating' },
          { key: 'status', header: 'Status' },
          { key: 'title', header: 'Title' },
        ],
      ),
    );
  }

  private data(
    dto: Partial<CreateReviewDto>,
  ): Prisma.ReviewUncheckedCreateInput {
    return {
      productId: dto.productId,
      customerName: dto.customerName,
      customerEmail: dto.customerEmail,
      rating: dto.rating,
      title: dto.title,
      content: dto.content,
      status: dto.status?.toUpperCase() as any,
    } as Prisma.ReviewUncheckedCreateInput;
  }

  private where(query: ReviewQueryDto): Prisma.ReviewWhereInput {
    const search = containsInsensitive(query.search);
    return {
      productId: query.productId,
      status: query.status?.toUpperCase() as any,
      OR: search
        ? [
            { customerName: search },
            { customerEmail: search },
            { title: search },
            { content: search },
            { product: { name: search } },
          ]
        : undefined,
    };
  }

  private present(review: any) {
    return {
      ...review,
      status: String(review.status).toLowerCase(),
      productName: review.product?.name,
    };
  }
}
