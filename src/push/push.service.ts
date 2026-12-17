import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

export interface PushMessage {
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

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

  async sendToCustomer(customerId: string, message: PushMessage) {
    if (this.config.get<string>('EXPO_PUSH_ENABLED') !== 'true') return;
    const accessToken = this.config.get<string>('EXPO_ACCESS_TOKEN');
    try {
      // Inside the try: callers don't await this, so a database error here
      // would be an unhandled rejection and stop the process.
      const tokens = await this.prisma.devicePushToken.findMany({
        where: { customerId },
        select: { token: true },
      });
      if (!tokens.length) return;

      const response = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(
          tokens.map(({ token }) => ({
            to: token,
            sound: 'default',
            title: message.title,
            body: message.body,
            data: message.data ?? {},
          })),
        ),
      });
      if (!response.ok) {
        this.logger.warn(`Expo push failed with status ${response.status}.`);
        return;
      }
      await this.pruneInvalidTokens(
        tokens.map(({ token }) => token),
        (await response.json()) as {
          data?: Array<{ status: string; details?: { error?: string } }>;
        },
      );
    } catch (error) {
      this.logger.warn(
        `Expo push error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Removes tokens Expo reports as no longer registered. */
  private async pruneInvalidTokens(
    tokens: string[],
    result: { data?: Array<{ status: string; details?: { error?: string } }> },
  ) {
    const stale = (result.data ?? [])
      .map((ticket, index) =>
        ticket.status === 'error' &&
        ticket.details?.error === 'DeviceNotRegistered'
          ? tokens[index]
          : null,
      )
      .filter((token): token is string => Boolean(token));
    if (stale.length) {
      await this.prisma.devicePushToken.deleteMany({
        where: { token: { in: stale } },
      });
    }
  }
}
