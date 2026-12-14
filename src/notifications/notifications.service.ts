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
  CreateNotificationDto,
  NotificationQueryDto,
  UpdateNotificationDto,
} from './dto/notification.dto';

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
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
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

  async create(dto: CreateNotificationDto, audit: AuditLogInput) {
    const notification = await this.prisma.notification.create({ data: dto });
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
    const notification = await this.prisma.notification.update({
      where: { id },
      data: dto,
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
    const notification = await this.prisma.notification.delete({
      where: { id },
    });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'notifications',
      targetId: id,
      targetLabel: notification.title,
    });
    return { success: true };
  }

  async read(id: string, audit: AuditLogInput) {
    const notification = await this.prisma.notification.update({
      where: { id },
      data: { status: 'READ', readAt: new Date() },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'notifications',
      targetId: id,
      targetLabel: notification.title,
      metadata: { status: 'READ' },
    });
    return this.present(notification);
  }

  async bulkRead(ids: string[], audit: AuditLogInput) {
    const result = await this.prisma.notification.updateMany({
      where: { id: { in: ids } },
      data: { status: 'READ', readAt: new Date() },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'notifications',
      metadata: { ids, count: result.count, status: 'READ' },
    });
    return { success: true, count: result.count };
  }

  async markAllRead(userId: string | undefined, audit: AuditLogInput) {
    const result = await this.prisma.notification.updateMany({
      where: { status: 'UNREAD', userId },
      data: { status: 'READ', readAt: new Date() },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'notifications',
      metadata: { userId, count: result.count, status: 'READ' },
    });
    return { success: true, count: result.count };
  }

  async bulkDelete(ids: string[], audit: AuditLogInput) {
    const result = await this.prisma.notification.deleteMany({
      where: { id: { in: ids } },
    });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'notifications',
      metadata: { ids, count: result.count },
    });
    return { success: true, count: result.count };
  }

  async export(query: NotificationQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.notification.findMany({
      where: this.where(query),
      take: 5000,
      orderBy: { createdAt: 'desc' },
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
          { key: 'module', header: 'Module' },
          { key: 'targetId', header: 'Target ID' },
          { key: 'status', header: 'Status' },
          { key: 'createdAt', header: 'Created At' },
        ],
      ),
    );
  }

  private where(query: NotificationQueryDto): Prisma.NotificationWhereInput {
    const search = containsInsensitive(query.search);
    return {
      status: query.status?.toUpperCase() as any,
      module: query.module,
      userId: query.userId,
      OR: search
        ? [{ title: search }, { body: search }, { module: search }]
        : undefined,
    };
  }

  private present(notification: any) {
    return {
      ...notification,
      status: String(notification.status).toLowerCase(),
    };
  }
}
