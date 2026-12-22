import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { bulkResult } from '../common/utils/bulk';
import { csvExport, toCsv } from '../common/utils/csv';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { CustomerNotifierService } from '../push/customer-notifier.service';
import { PrismaService } from '../prisma/prisma.service';
import { err } from '../common/i18n/translate';

const SORT_FIELDS = {
  productName: (direction: 'asc' | 'desc') => ({
    product: { name: direction },
  }),
  authorName: 'customerName',
  customerName: 'customerName',
  rating: 'rating',
  status: 'status',
  updatedAt: 'updatedAt',
  createdAt: 'createdAt',
};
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
    @Optional() private readonly notifier?: CustomerNotifierService,
  ) {}

  async list(query: ReviewQueryDto) {
    const where = this.where(query);
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.review.findMany({
        where,
        include: { product: true },
        orderBy: resolveOrderBy(query, SORT_FIELDS),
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

  async get(id: string) {
    const review = await this.prisma.review.findUnique({
      where: { id },
      include: { product: true },
    });
    if (!review) throw new NotFoundException(err('review.notFound'));
    return this.present(review);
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
    return bulkResult([id], [id]);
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

  async reply(id: string, text: string, audit: AuditLogInput) {
    const current = await this.get(id);
    const reply = text.trim() || null;
    const review = await this.prisma.review.update({
      where: { id },
      data: {
        reply,
        repliedAt: reply ? new Date() : null,
        repliedById: reply ? audit.actorId : null,
      },
      include: { product: true },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'reviews',
      targetId: id,
      targetLabel: review.title ?? review.customerName,
      metadata: { reply: Boolean(reply) },
    });
    // The first answer only; corrections are silent.
    if (reply && !current.reply && review.customerId) {
      await this.notifier
        ?.notify(review.customerId, {
          text: {
            key: 'reviewReply',
            params: { name: review.product?.name ?? '' },
          },
          module: 'reviews',
          targetId: review.productId ?? undefined,
        })
        .catch(() => undefined);
    }
    return this.present(review);
  }

  async bulkStatus(
    dto: BulkReviewStatusDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const status = dto.status.toUpperCase();
    const existing = await this.existingIds(dto.ids);
    if (existing.length) {
      await this.prisma.review.updateMany({
        where: { id: { in: existing } },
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
        metadata: { ids: existing, status, count: existing.length },
      });
    }
    return bulkResult(dto.ids, existing);
  }

  async bulkDelete(ids: string[], audit: AuditLogInput) {
    const existing = await this.existingIds(ids);
    if (existing.length) {
      await this.prisma.review.deleteMany({ where: { id: { in: existing } } });
      await this.audit.write({
        ...audit,
        action: 'delete',
        module: 'reviews',
        metadata: { ids: existing, count: existing.length },
      });
    }
    return bulkResult(ids, existing);
  }

  private async existingIds(ids: string[]) {
    const rows = await this.prisma.review.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async export(query: ReviewQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.review.findMany({
      where: this.where(query),
      include: { product: true },
      take: 5000,
      orderBy: resolveOrderBy(query, SORT_FIELDS),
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
          { key: 'comment', header: 'Comment' },
          { key: 'createdAt', header: 'Created At' },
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
      rating: query.rating,
      status:
        query.status && query.status !== 'all'
          ? (query.status.toUpperCase() as any)
          : undefined,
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

  present(review: any) {
    return {
      ...review,
      status: String(review.status).toLowerCase(),
      productName: review.product?.name ?? '',
      authorName: review.customerName,
      comment: review.content,
      title: review.title ?? '',
    };
  }
}
