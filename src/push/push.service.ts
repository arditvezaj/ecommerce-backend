import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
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
  data?: Array<{
    status: string;
    message?: string;
    details?: { error?: string };
  }>;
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
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** Says so at startup when pushes are off: otherwise nothing is logged and nothing is sent. */
  onModuleInit() {
    if (!this.enabled) {
      this.logger.warn(
        'Push notifications are off: set EXPO_PUSH_ENABLED=true to send them.',
      );
    }
  }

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
      const body = await response.text().catch(() => '');
      this.logger.warn(
        `Expo push failed with status ${response.status} for ${tokens.length} device(s): ${body.slice(0, 500)}`,
      );
      return [];
    }
    const result = (await response.json()) as ExpoTickets;
    const stale: string[] = [];
    (result.data ?? []).forEach((ticket, index) => {
      if (ticket.status !== 'error') return;
      const token = tokens[index];
      const error = ticket.details?.error ?? 'unknown';
      this.logger.warn(
        `Expo push rejected for ${maskToken(token)}: ${error}${ticket.message ? ` (${ticket.message})` : ''}`,
      );
      if (error === 'DeviceNotRegistered' && token) stale.push(token);
    });
    return stale;
  }
}

/** Enough of a token to tell devices apart in logs, without writing the whole token there. */
function maskToken(token: string | undefined) {
  if (!token) return 'an unknown device';
  const inner = /\[(.+)\]$/.exec(token)?.[1] ?? token;
  return `token …${inner.slice(-6)}`;
}
