import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { User } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { resolveLocale } from '../common/i18n/locale';
import { requestedLocale } from '../common/i18n/request-locale';
import { err, t } from '../common/i18n/translate';
import { adminAccessSecret } from '../config/env';
import { MailService } from '../mail/mail.service';
import { buildSimpleEmail } from '../mail/simple-email';
import { PrismaService } from '../prisma/prisma.service';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  openSecret,
  otpauthUrl,
  sealSecret,
  verifyTotp,
} from './totp';

const RESET_TTL_MINUTES = 30;
const RESET_COOLDOWN_MS = 60_000;
const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

/** Staff password reset by email, and two-factor login (TOTP). */
@Injectable()
export class AccountSecurityService {
  private readonly logger = new Logger(AccountSecurityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly audit: AuditLogsService,
  ) {}

  // -------------------------------------------------------- password reset

  /** Always the same answer at the same speed: never reveals who has an account. */
  forgotPassword(email: string) {
    void this.sendReset(email.toLowerCase().trim(), requestedLocale()).catch(
      (error: unknown) =>
        this.logger.error(
          `Staff password reset failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
    );
    return { success: true };
  }

  private async sendReset(email: string, requested: string | null) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user?.status !== 'ACTIVE') return;
    const recent = await this.prisma.userPasswordReset.findFirst({
      where: {
        userId: user.id,
        createdAt: { gt: new Date(Date.now() - RESET_COOLDOWN_MS) },
      },
    });
    if (recent) return;

    const token = randomBytes(32).toString('base64url');
    await this.prisma.userPasswordReset.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    await this.prisma.userPasswordReset.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000),
      },
    });

    const base = (
      this.config.get<string>('DASHBOARD_URL') || 'http://localhost:3000'
    ).replace(/\/+$/, '');
    const link = `${base}/reset-password?token=${encodeURIComponent(token)}`;
    if (!this.mail.configured) {
      const dev = process.env.NODE_ENV !== 'production';
      this.logger.warn(
        `SMTP not configured; staff reset email not sent.${dev ? ` link=${link}` : ''}`,
      );
      return;
    }
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
    });
    const locale = resolveLocale(requested, settings?.defaultLocale);
    const store = settings?.storeName ?? 'AG Market';
    await this.mail.send({
      to: user.email,
      ...buildSimpleEmail({
        locale,
        storeName: store,
        customerName: user.name,
        subject: t('email.staffReset.subject', { store }, locale),
        paragraphs: [
          t('email.staffReset.intro', { store }, locale),
          t('email.staffReset.ignore', { minutes: RESET_TTL_MINUTES }, locale),
        ],
        button: { label: t('email.reset.button', {}, locale), url: link },
      }),
    });
  }

  /** Sets the new password and signs the account out everywhere. */
  async resetPassword(token: string, password: string) {
    const invalid = () => new BadRequestException(err('auth.linkInvalid'));
    const row = await this.prisma.userPasswordReset.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: true },
    });
    if (
      !row ||
      row.usedAt ||
      row.expiresAt <= new Date() ||
      row.user.status !== 'ACTIVE'
    )
      throw invalid();
    const passwordHash = await argon2.hash(password);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.userPasswordReset.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (!claimed.count) throw invalid();
      await tx.user.update({
        where: { id: row.userId },
        data: { passwordHash },
      });
      await tx.refreshToken.updateMany({
        where: { userId: row.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.write(
        {
          actorId: row.userId,
          action: 'update',
          module: 'profile',
          targetId: row.userId,
          targetLabel: row.user.email,
          metadata: { passwordReset: true },
        },
        tx,
      );
    });
    return { success: true };
  }

  // ------------------------------------------------------------ two-factor

  /** Second step of login. No-op for accounts without two-factor. */
  async assertSecondFactor(
    user: Pick<
      User,
      'id' | 'totpSecret' | 'totpEnabledAt' | 'totpLastStep' | 'recoveryCodes'
    >,
    code?: string,
  ) {
    if (!user.totpEnabledAt || !user.totpSecret) return;
    if (!code?.trim())
      throw new UnauthorizedException(err('auth.twoFactorRequired'));
    if (!(await this.consume(user, code.trim())))
      throw new UnauthorizedException(err('auth.twoFactorInvalid'));
  }

  status(userId: string) {
    return this.prisma.user
      .findUniqueOrThrow({
        where: { id: userId },
        select: { totpEnabledAt: true, recoveryCodes: true },
      })
      .then((user) => ({
        enabled: Boolean(user.totpEnabledAt),
        enabledAt: user.totpEnabledAt,
        recoveryCodesLeft: user.totpEnabledAt ? user.recoveryCodes.length : 0,
      }));
  }

  /** New secret to scan; not active until `enable` proves the app works. */
  async setup(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (user.totpEnabledAt)
      throw new BadRequestException(err('auth.twoFactorAlreadyOn'));
    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: { id: userId },
      data: { totpSecret: sealSecret(secret, this.key), totpLastStep: null },
    });
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
      select: { storeName: true },
    });
    return {
      secret,
      otpauthUrl: otpauthUrl(
        settings?.storeName ?? 'AG Market',
        user.email,
        secret,
      ),
    };
  }

  /** Turns two-factor on; the recovery codes are shown only here. */
  async enable(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (user.totpEnabledAt)
      throw new BadRequestException(err('auth.twoFactorAlreadyOn'));
    const step = user.totpSecret
      ? verifyTotp(openSecret(user.totpSecret, this.key), code)
      : null;
    if (step === null)
      throw new BadRequestException(err('auth.twoFactorInvalid'));
    const recoveryCodes = generateRecoveryCodes();
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        totpEnabledAt: new Date(),
        totpLastStep: step,
        recoveryCodes: recoveryCodes.map(hashRecoveryCode),
      },
    });
    await this.auditTwoFactor(userId, userId, user.email, 'enabled');
    return { enabled: true, recoveryCodes };
  }

  async disable(userId: string, password: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (!(await argon2.verify(user.passwordHash, password)))
      throw new UnauthorizedException(err('auth.passwordIncorrect'));
    await this.assertSecondFactor(user, code);
    await this.clear(userId);
    await this.auditTwoFactor(userId, userId, user.email, 'disabled');
    return { enabled: false };
  }

  /** An administrator helps someone who lost their phone and recovery codes. */
  async resetFor(userId: string, actorId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new BadRequestException(err('user.notFound'));
    await this.clear(userId);
    await this.auditTwoFactor(userId, actorId, user.email, 'reset');
    return { enabled: false };
  }

  private clear(userId: string) {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        totpSecret: null,
        totpEnabledAt: null,
        totpLastStep: null,
        recoveryCodes: [],
      },
    });
  }

  /** Accepts an authenticator or recovery code once, even under concurrency. */
  private async consume(
    user: Pick<User, 'id' | 'totpSecret' | 'totpLastStep' | 'recoveryCodes'>,
    code: string,
  ) {
    const step = verifyTotp(
      openSecret(user.totpSecret!, this.key),
      code,
      user.totpLastStep,
    );
    if (step !== null) {
      const claimed = await this.prisma.user.updateMany({
        where: {
          id: user.id,
          OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }],
        },
        data: { totpLastStep: step },
      });
      return claimed.count > 0;
    }
    const hash = hashRecoveryCode(code);
    if (!user.recoveryCodes.includes(hash)) return false;
    const claimed = await this.prisma.user.updateMany({
      where: { id: user.id, recoveryCodes: { has: hash } },
      data: { recoveryCodes: user.recoveryCodes.filter((c) => c !== hash) },
    });
    return claimed.count > 0;
  }

  private auditTwoFactor(
    userId: string,
    actorId: string,
    label: string,
    change: string,
  ) {
    return this.audit.write({
      actorId,
      action: 'update',
      module: 'users',
      targetId: userId,
      targetLabel: label,
      metadata: { twoFactor: change },
    });
  }

  private get key() {
    return (
      this.config.get<string>('TOTP_ENCRYPTION_KEY') ||
      adminAccessSecret(this.config)
    );
  }
}
