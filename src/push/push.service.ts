import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { resolveLocale } from '../common/i18n/locale';
import {
  renderNotification,
  type NotificationText,
} from '../common/i18n/notifications';
import { PrismaService } from '../prisma/prisma.service';

export interface PushMessage {
  /** Written per device, in the language the device registered with. */
  text: NotificationText;
  data?: Record<string, unknown>;
}

/** A registered device: its Expo token and app language (null for devices registered before languages were saved). */
interface PushDevice {
  token: string;
  locale: string | null;
}

type ExpoTickets = {
  data?: Array<{ status: string; details?: { error?: string } }>;
};

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_TOKEN_PATTERN = /^(Exponent|Expo)PushToken\[.+\]$/;

/**
 * Sends push notifications to the mobile app through the Expo Push API.
 * Disabled unless EXPO_PUSH_ENABLED=true, so local development and tests
 * never make outbound calls. Failures are logged and never thrown: a push
 * is best-effort and must not roll back the business action behind it.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  isValidToken(token: string) {
    return EXPO_TOKEN_PATTERN.test(token);
  }

  private get enabled() {
    return this.config.get<string>('EXPO_PUSH_ENABLED') === 'true';
  }

  async sendToCustomer(customerId: string, message: PushMessage) {
    if (!this.enabled) return;
    await this.guard(async () => {
      // Inside the guard: callers don't await this, so a database error here
      // would be an unhandled rejection and stop the process.
      const tokens = await this.prisma.devicePushToken.findMany({
        where: { customerId },
        select: { token: true, locale: true },
      });
      const stale = await this.send(tokens, message);
      if (stale.length) {
        await this.prisma.devicePushToken.deleteMany({
          where: { token: { in: stale } },
        });
      }
    });
  }

  /** Pushes to every staff-app device of the given staff members. */
  async sendToStaff(userIds: string[], message: PushMessage) {
    if (!this.enabled || !userIds.length) return;
    await this.guard(async () => {
      const tokens = await this.prisma.staffDevicePushToken.findMany({
        where: { userId: { in: userIds } },
        select: { token: true, locale: true },
      });
      const stale = await this.send(tokens, message);
      if (stale.length) {
        await this.prisma.staffDevicePushToken.deleteMany({
          where: { token: { in: stale } },
        });
      }
    });
  }

  private async guard(work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      this.logger.warn(
        `Expo push error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Sends the message to each device in its own language (else the store's
   * default language); returns tokens Expo says are gone.
   */
  private async send(devices: PushDevice[], message: PushMessage) {
    if (!devices.length) return [];
    const tokens = devices.map(({ token }) => token);
    const settings = devices.some(({ locale }) => !locale)
      ? await this.prisma.appSettings.findUnique({
          where: { singleton: true },
          select: { defaultLocale: true },
        })
      : null;
    const accessToken = this.config.get<string>('EXPO_ACCESS_TOKEN');
    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(
        devices.map(({ token, locale }) => ({
          to: token,
          sound: 'default',
          ...renderNotification(
            message.text,
            resolveLocale(locale, settings?.defaultLocale),
          ),
          data: message.data ?? {},
        })),
      ),
    });
    if (!response.ok) {
      this.logger.warn(`Expo push failed with status ${response.status}.`);
      return [];
    }
    const result = (await response.json()) as ExpoTickets;
    return (result.data ?? [])
      .map((ticket, index) =>
        ticket.status === 'error' &&
        ticket.details?.error === 'DeviceNotRegistered'
          ? tokens[index]
          : null,
      )
      .filter((token): token is string => Boolean(token));
  }
}
