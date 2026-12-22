import { Injectable, Logger } from '@nestjs/common';
import type { PermissionAction, PermissionModule } from '../common/constants';
import {
  notificationColumns,
  type NotificationText,
} from '../common/i18n/notifications';
import { PermissionsService } from '../permissions/permissions.service';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from './push.service';

export interface StaffNotice {
  /** What it says; the panel shows it in each reader's language, pushes in each device's. */
  text: NotificationText;
  /** Notification module, also used by the app to route a tapped push. */
  module: 'orders' | 'inventory' | 'support';
  targetId?: string;
  /** Only staff holding this permission get the push. */
  audience: { module: PermissionModule; action: PermissionAction };
  data?: Record<string, unknown>;
}

/**
 * Alerts staff about events that need someone to act: new orders, low stock,
 * refund requests. Each alert is stored as a shared admin notification (so it
 * also shows in the web panel) and pushed to the staff-app devices of active
 * staff whose permissions match the notice's audience.
 *
 * Best-effort: never throws, so call it after the business change commits.
 */
@Injectable()
export class StaffNotifierService {
  private readonly logger = new Logger(StaffNotifierService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly permissions: PermissionsService,
  ) {}

  async notify(notice: StaffNotice) {
    try {
      await this.prisma.notification.create({
        data: {
          ...notificationColumns(notice.text),
          module: notice.module,
          targetId: notice.targetId,
        },
      });
      const recipients = await this.recipients(notice.audience);
      await this.push.sendToStaff(recipients, {
        text: notice.text,
        data: {
          ...notice.data,
          scope: 'staff',
          module: notice.module,
          targetId: notice.targetId,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Staff notification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Active staff with a staff-app device and the required permission. */
  private async recipients(audience: StaffNotice['audience']) {
    const users = await this.prisma.user.findMany({
      where: { status: 'ACTIVE', staffDevices: { some: {} } },
      select: { id: true },
    });
    const allowed: string[] = [];
    for (const user of users) {
      const effective = await this.permissions.resolveEffectivePermissions(
        user.id,
      );
      if (
        this.permissions.hasPermission(
          effective,
          audience.module,
          audience.action,
        )
      ) {
        allowed.push(user.id);
      }
    }
    return allowed;
  }
}
