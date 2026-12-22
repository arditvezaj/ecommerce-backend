import { Injectable, NotFoundException } from '@nestjs/common';
import { Notification, Prisma } from '@prisma/client';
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
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateNotificationDto,
  NotificationQueryDto,
  UpdateNotificationDto,
} from './dto/notification.dto';
import { localizeNotification } from '../common/i18n/notifications';
import { err } from '../common/i18n/translate';

const SORT_FIELDS = {
  title: 'title',
  module: 'module',
  read: 'status',
  status: 'status',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
};

/**
 * Admin notifications. Rows addressed to a storefront customer
 * (`customerId` set) belong to the mobile app inbox and are never visible
 * or mutable through these endpoints.
 */
const ADMIN_SCOPE = {
  customerId: null,
} satisfies Prisma.NotificationWhereInput;

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list(query: NotificationQueryDto) {
    const where = this.where(query);
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.notification.count({ where }),
    ]);
    return collectionResponse(
      rows.map((row) => this.present(row)),
      totalItems,
      query,
    );
  }

  async latest(take: number) {
    const rows = await this.prisma.notification.findMany({
      where: ADMIN_SCOPE,
      orderBy: { createdAt: 'desc' },
      take,
    });
    return rows.map((row) => this.present(row));
  }

  async get(id: string) {
    return this.present(await this.load(id));
  }

  async create(dto: CreateNotificationDto, audit: AuditLogInput) {
    const notification = await this.prisma.notification.create({
      data: this.data(dto) as Prisma.NotificationUncheckedCreateInput,
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'notifications',
      targetId: notification.id,
      targetLabel: notification.title,
    });
    return this.present(notification);
  }

  async update(id: string, dto: UpdateNotificationDto, audit: AuditLogInput) {
    await this.load(id);
    const notification = await this.prisma.notification.update({
      where: { id },
      data: this.data(dto),
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'notifications',
      targetId: id,
      targetLabel: notification.title,
    });
    return this.present(notification);
  }

  async delete(id: string, audit: AuditLogInput) {
    const notification = await this.load(id);
    await this.prisma.notification.delete({ where: { id } });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'notifications',
      targetId: id,
      targetLabel: notification.title,
    });
    return bulkResult([id], [id]);
  }

  async read(id: string, audit: AuditLogInput, read = true) {
    await this.load(id);
    const notification = await this.prisma.notification.update({
      where: { id },
      data: this.readState(read),
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'notifications',
      targetId: id,
      targetLabel: notification.title,
      metadata: { status: read ? 'READ' : 'UNREAD' },
    });
    return this.present(notification);
  }

  async bulkRead(ids: string[], audit: AuditLogInput, read = true) {
    const existing = await this.existingIds(ids);
    await this.prisma.notification.updateMany({
      where: { id: { in: existing } },
      data: this.readState(read),
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'notifications',
      metadata: {
        ids: existing,
        count: existing.length,
        status: read ? 'READ' : 'UNREAD',
      },
    });
    return bulkResult(ids, existing);
  }

  /** Marks every unread admin notification that is global or addressed to `userId`. */
  async markAllRead(userId: string | undefined, audit: AuditLogInput) {
    const where: Prisma.NotificationWhereInput = {
      ...ADMIN_SCOPE,
      status: 'UNREAD',
      OR: [{ userId: null }, ...(userId ? [{ userId }] : [])],
    };
    const ids = (
      await this.prisma.notification.findMany({ where, select: { id: true } })
    ).map((row) => row.id);
    await this.prisma.notification.updateMany({
      where: { id: { in: ids } },
      data: this.readState(true),
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'notifications',
      metadata: { userId, count: ids.length, status: 'READ' },
    });
    return bulkResult(ids, ids);
  }

  async bulkDelete(ids: string[], audit: AuditLogInput) {
    const existing = await this.existingIds(ids);
    await this.prisma.notification.deleteMany({
      where: { id: { in: existing } },
    });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'notifications',
      metadata: { ids: existing, count: existing.length },
    });
    return bulkResult(ids, existing);
  }

  async export(query: NotificationQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.notification.findMany({
      where: this.where(query),
      take: 5000,
      orderBy: resolveOrderBy(query, SORT_FIELDS),
    });
    await this.audit.write({
      ...audit,
      action: 'export',
      module: 'notifications',
    });
    return csvExport(
      `notifications-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        rows.map((row) => this.present(row)),
        [
          { key: 'title', header: 'Title' },
          { key: 'message', header: 'Message' },
          { key: 'module', header: 'Module' },
          { key: 'targetId', header: 'Target ID' },
          { key: 'status', header: 'Status' },
          { key: 'createdAt', header: 'Created At' },
        ],
      ),
    );
  }

  private async load(id: string) {
    const notification = await this.prisma.notification.findFirst({
      where: { id, ...ADMIN_SCOPE },
    });
    if (!notification)
      throw new NotFoundException(err('notification.notFound'));
    return notification;
  }

  private async existingIds(ids: string[]) {
    const rows = await this.prisma.notification.findMany({
      where: { id: { in: ids }, ...ADMIN_SCOPE },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  private readState(read: boolean) {
    return read
      ? { status: 'READ' as const, readAt: new Date() }
      : { status: 'UNREAD' as const, readAt: null };
  }

  private data(
    dto: UpdateNotificationDto,
  ): Prisma.NotificationUncheckedUpdateInput {
    // Text typed by staff replaces a system message, and is shown exactly as typed.
    const rewritten = dto.title !== undefined || dto.body !== undefined;
    return {
      title: dto.title,
      body: dto.body,
      ...(rewritten ? { messageKey: null, messageParams: Prisma.DbNull } : {}),
      module: dto.module,
      targetId: dto.targetId,
      userId: dto.userId,
      ...(dto.read !== undefined ? this.readState(dto.read) : {}),
    };
  }

  private where(query: NotificationQueryDto): Prisma.NotificationWhereInput {
    const search = containsInsensitive(query.search);
    const readFilter =
      query.read === 'read' || query.read === 'true'
        ? 'READ'
        : query.read === 'unread' || query.read === 'false'
          ? 'UNREAD'
          : undefined;
    return {
      ...ADMIN_SCOPE,
      status: readFilter ?? (query.status?.toUpperCase() as any),
      module: query.module || undefined,
      userId: query.userId,
      OR: search
        ? [{ title: search }, { body: search }, { module: search }]
        : undefined,
    };
  }

  /** System notifications come out in the reader's language (Accept-Language). */
  present(notification: Notification) {
    const { messageKey, messageParams, ...row } = notification;
    const text = localizeNotification({ ...row, messageKey, messageParams });
    return {
      ...row,
      ...text,
      status: String(notification.status).toLowerCase(),
      message: text.body,
      read: notification.status === 'READ',
      module: notification.module ?? 'dashboard',
    };
  }
}
