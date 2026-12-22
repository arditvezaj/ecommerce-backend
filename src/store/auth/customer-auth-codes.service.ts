import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CustomerAuthCode, CustomerAuthCodePurpose } from '@prisma/client';
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'crypto';
import { resolveLocale, type StoreLocale } from '../../common/i18n/locale';
import { requestedLocale } from '../../common/i18n/request-locale';
import { err, type LocalizedErrorBody } from '../../common/i18n/translate';
import { buildAccountEmail } from '../../mail/account-email';
import { MailService } from '../../mail/mail.service';
import { PrismaService } from '../../prisma/prisma.service';
import { customerAccessSecret } from './customer-jwt.strategy';

/** Password-reset codes and links live 30 minutes. */
export const RESET_TTL_MINUTES = 30;
/** Email-confirmation codes and links live 24 hours. */
export const VERIFY_TTL_MINUTES = 24 * 60;
/** Wrong codes allowed per code; after that only the link (or a new code) works. */
export const MAX_CODE_ATTEMPTS = 5;
/** A new code for the same purpose is sent at most this often per customer. */
export const RESEND_COOLDOWN_SECONDS = 60;

const TTL_MINUTES: Record<CustomerAuthCodePurpose, number> = {
  PASSWORD_RESET: RESET_TTL_MINUTES,
  EMAIL_VERIFICATION: VERIFY_TTL_MINUTES,
};

const DEEP_LINK_PATH: Record<CustomerAuthCodePurpose, string> = {
  PASSWORD_RESET: 'reset-password',
  EMAIL_VERIFICATION: 'verify-email',
};

export const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

/** Address that opens the mobile app, e.g. agmarket://cart. */
export const appLink = (configured: string | undefined, path: string) => {
  const base = configured || 'agmarket://';
  return `${base}${base.endsWith('/') ? '' : '/'}${path}`;
};

export const generateCode = () =>
  String(randomInt(0, 1_000_000)).padStart(6, '0');

export const isSixDigitCode = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{6}$/.test(value);

export interface AuthCodeRecipient {
  id: string;
  email: string;
  name: string;
}

export type IssueResult =
  { sent: true } | { sent: false; retryAfterSeconds: number };

/**
 * One-time secrets emailed to customers for password reset and email
 * confirmation. Each email carries a 6-digit code to type and a deep link
 * with a long random token. Only hashes are stored; a new code revokes the
 * older ones of the same purpose; codes are single use, expire, and lock
 * after MAX_CODE_ATTEMPTS wrong guesses.
 */
@Injectable()
export class CustomerAuthCodesService {
  private readonly logger = new Logger(CustomerAuthCodesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Creates a fresh code (revoking older ones) and emails it. Returns
   * `sent: false` without doing anything when one was sent moments ago.
   */
  async issue(
    customer: AuthCodeRecipient,
    purpose: CustomerAuthCodePurpose,
  ): Promise<IssueResult> {
    const now = new Date();
    const recent = await this.prisma.customerAuthCode.findFirst({
      where: {
        customerId: customer.id,
        purpose,
        usedAt: null,
        revokedAt: null,
        createdAt: {
          gt: new Date(now.getTime() - RESEND_COOLDOWN_SECONDS * 1000),
        },
      },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (recent) {
      const elapsed = Math.floor(
        (now.getTime() - recent.createdAt.getTime()) / 1000,
      );
      return {
        sent: false,
        retryAfterSeconds: Math.max(1, RESEND_COOLDOWN_SECONDS - elapsed),
      };
    }

    const id = randomUUID();
    const code = generateCode();
    const token = randomBytes(32).toString('base64url');
    const minutes = TTL_MINUTES[purpose];
    // Computed now, while the request's language is still known.
    const locale = await this.emailLocale();

    await this.prisma.$transaction([
      this.prisma.customerAuthCode.updateMany({
        where: {
          customerId: customer.id,
          purpose,
          usedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: now },
      }),
      this.prisma.customerAuthCode.create({
        data: {
          id,
          customerId: customer.id,
          purpose,
          email: customer.email,
          codeHash: this.hashCode(id, code),
          tokenHash: sha256(token),
          expiresAt: new Date(now.getTime() + minutes * 60_000),
        },
      }),
    ]);

    await this.send(customer, purpose, { code, token, minutes, locale });
    return { sent: true };
  }

  /** Like `issue`, but in the background: never throws, never delays the caller. */
  issueInBackground(
    customer: AuthCodeRecipient,
    purpose: CustomerAuthCodePurpose,
  ) {
    void this.issue(customer, purpose).catch((error: unknown) =>
      this.logger.error(
        `Could not send ${purpose} email to customer ${customer.id}: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }

  /**
   * Spends the customer's current code. Wrong, expired, used, revoked and
   * locked codes all fail the same way (auth.codeInvalid).
   */
  async consumeCode(
    customerId: string,
    purpose: CustomerAuthCodePurpose,
    code: string,
  ): Promise<CustomerAuthCode> {
    const invalid = () => new BadRequestException(err('auth.codeInvalid'));
    if (!isSixDigitCode(code)) throw invalid();
    const current = await this.prisma.customerAuthCode.findFirst({
      where: {
        customerId,
        purpose,
        usedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!current || current.attempts >= MAX_CODE_ATTEMPTS) throw invalid();

    if (!this.codeMatches(current, code)) {
      // Counted atomically, so parallel guesses cannot exceed the limit.
      await this.prisma.customerAuthCode.updateMany({
        where: { id: current.id, attempts: { lt: MAX_CODE_ATTEMPTS } },
        data: { attempts: { increment: 1 } },
      });
      throw invalid();
    }
    return this.claim(current, invalid);
  }

  /** Spends a link token. Anything wrong with it fails as auth.linkInvalid. */
  async consumeToken(
    token: string,
    purpose: CustomerAuthCodePurpose,
  ): Promise<CustomerAuthCode> {
    const invalid = () => new BadRequestException(err('auth.linkInvalid'));
    const row = await this.findToken(token);
    if (
      !row ||
      row.purpose !== purpose ||
      row.usedAt ||
      row.revokedAt ||
      row.expiresAt <= new Date()
    ) {
      throw invalid();
    }
    return this.claim(row, invalid);
  }

  /** The code row a link token belongs to, in any state. */
  findToken(token: string) {
    if (!token || token.length > 200) return Promise.resolve(null);
    return this.prisma.customerAuthCode.findUnique({
      where: { tokenHash: sha256(token) },
    });
  }

  /** Revokes every open code of a purpose (after a password change, say). */
  async revokeAll(customerId: string, purpose: CustomerAuthCodePurpose) {
    await this.prisma.customerAuthCode.updateMany({
      where: { customerId, purpose, usedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Throws 429 auth.resendTooSoon for a cooled-down issue result. */
  static assertSent(result: IssueResult) {
    if (!result.sent) {
      const body: LocalizedErrorBody = err('auth.resendTooSoon', {
        seconds: result.retryAfterSeconds,
      });
      throw new HttpException(body, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  /** Deep link into the app, e.g. agmarket://reset-password?token=… */
  deepLink(purpose: CustomerAuthCodePurpose, token: string) {
    return appLink(
      this.config.get<string>('APP_DEEP_LINK_BASE'),
      `${DEEP_LINK_PATH[purpose]}?token=${encodeURIComponent(token)}`,
    );
  }

  /** Single use: only the first of two concurrent requests gets the row. */
  private async claim(
    row: CustomerAuthCode,
    invalid: () => BadRequestException,
  ): Promise<CustomerAuthCode> {
    const usedAt = new Date();
    const claimed = await this.prisma.customerAuthCode.updateMany({
      where: { id: row.id, usedAt: null, revokedAt: null },
      data: { usedAt },
    });
    if (claimed.count === 0) throw invalid();
    return { ...row, usedAt };
  }

  private codeMatches(row: CustomerAuthCode, code: string) {
    const expected = Buffer.from(row.codeHash, 'hex');
    const actual = Buffer.from(this.hashCode(row.id, code), 'hex');
    return (
      expected.length === actual.length && timingSafeEqual(expected, actual)
    );
  }

  /** Keyed and salted with the row id, so a leaked table can't be reversed offline. */
  private hashCode(id: string, code: string) {
    return createHmac(
      'sha256',
      `${customerAccessSecret(this.config)}:auth-code`,
    )
      .update(`${id}:${code}`)
      .digest('hex');
  }

  /** The request's language (the app sends Accept-Language), else the store default. */
  private async emailLocale(): Promise<StoreLocale> {
    const requested = requestedLocale();
    if (requested) return requested;
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
      select: { defaultLocale: true },
    });
    return resolveLocale(settings?.defaultLocale);
  }

  private async send(
    customer: AuthCodeRecipient,
    purpose: CustomerAuthCodePurpose,
    secret: {
      code: string;
      token: string;
      minutes: number;
      locale: StoreLocale;
    },
  ) {
    const link = this.deepLink(purpose, secret.token);
    if (!this.mail.configured) {
      // Local development without SMTP: print what the email would contain,
      // so the app flow can still be tested. Never in production.
      const dev = process.env.NODE_ENV !== 'production';
      this.logger.warn(
        `SMTP not configured; ${purpose} email to customer ${customer.id} not sent.${dev ? ` code=${secret.code} link=${link}` : ''}`,
      );
      return;
    }
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
      select: { storeName: true },
    });
    const content = buildAccountEmail({
      kind: purpose === 'PASSWORD_RESET' ? 'reset' : 'verify',
      locale: secret.locale,
      storeName: settings?.storeName ?? 'AG Market',
      customerName: customer.name,
      code: secret.code,
      link,
      minutes: secret.minutes,
    });
    await this.mail.send({ to: customer.email, ...content });
    this.logger.log(`${purpose} email sent to customer ${customer.id}.`);
  }
}
