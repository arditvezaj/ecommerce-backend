import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { collectionResponse, toSkipTake } from '../../common/utils/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { StoreNotificationQueryDto } from './dto/store-notification.dto';

@Injectable()
export class StoreNotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(customerId: string, query: StoreNotificationQueryDto) {
    const read = query.read === 'read' || query.read === 'true';
    const unread = query.read === 'unread' || query.read === 'false';
    const where: Prisma.NotificationWhereInput = {
      customerId,
      status: read ? 'READ' : unread ? 'UNREAD' : undefined,
    };
    const [rows, totalItems, unreadCount] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...toSkipTake(query),
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({
        where: { customerId, status: 'UNREAD' },
      }),
    ]);
    const page = collectionResponse(
      rows.map((row) => this.present(row)),
      totalItems,
      query,
    );
    return { ...page, meta: { ...page.meta, unreadCount }, unreadCount };
  }

  async unreadCount(customerId: string) {
    return {
      unreadCount: await this.prisma.notification.count({
        where: { customerId, status: 'UNREAD' },
      }),
    };
  }

  async setRead(customerId: string, id: string, read = true) {
    const result = await this.prisma.notification.updateMany({
      where: { id, customerId },
      data: read
        ? { status: 'READ', readAt: new Date() }
        : { status: 'UNREAD', readAt: null },
    });
    if (result.count === 0)
      throw new NotFoundException('Notification not found.');
    return this.present(
      await this.prisma.notification.findUniqueOrThrow({ where: { id } }),
    );
  }

  async readAll(customerId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { customerId, status: 'UNREAD' },
      data: { status: 'READ', readAt: new Date() },
    });
    return { success: true, count: result.count };
  }

  async delete(customerId: string, id: string) {
    const result = await this.prisma.notification.deleteMany({
      where: { id, customerId },
    });
    if (result.count === 0)
      throw new NotFoundException('Notification not found.');
    return { success: true };
  }

  private present(notification: any) {
    return {
      id: notification.id,
      title: notification.title,
      message: notification.body,
      body: notification.body,
      module: notification.module ?? null,
      targetId: notification.targetId ?? null,
      read: notification.status === 'READ',
      readAt: notification.readAt ?? null,
      createdAt: notification.createdAt,
    };
  }
}
