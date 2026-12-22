import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  notificationColumns,
  type NotificationText,
} from '../common/i18n/notifications';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from './push.service';

export interface CustomerNotice {
  /** What it says; stored as a key so each reader and device sees their own language. */
  text: NotificationText;
  module?: string;
  targetId?: string;
  data?: Record<string, unknown>;
}

/**
 * Stores an in-app notification for a customer (shown in the mobile app's
 * inbox) and sends a matching push notification, each in the language of
 * whoever reads it: the app's language for the inbox, the device's for pushes.
 *
 * Call `notify` after the surrounding transaction has committed; pass a
 * transaction client to `record` when the row must be written atomically,
 * then call `push` once committed.
 */
@Injectable()
export class CustomerNotifierService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  record(
    customerId: string,
    notice: CustomerNotice,
    client: Prisma.TransactionClient = this.prisma,
  ) {
    return client.notification.create({
      data: {
        customerId,
        ...notificationColumns(notice.text),
        module: notice.module,
        targetId: notice.targetId,
      },
    });
  }

  pushOnly(customerId: string, notice: CustomerNotice) {
    void this.push.sendToCustomer(customerId, {
      text: notice.text,
      data: {
        ...notice.data,
        module: notice.module,
        targetId: notice.targetId,
      },
    });
  }

  async notify(customerId: string, notice: CustomerNotice) {
    const notification = await this.record(customerId, notice);
    this.pushOnly(customerId, notice);
    return notification;
  }
}
