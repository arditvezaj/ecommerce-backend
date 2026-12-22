import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { presentCustomer } from '../common/store-presenters';
import { isUuid } from '../common/store.types';
import {
  ChangeCustomerPasswordDto,
  DeleteCustomerAccountDto,
  RegisterCustomerDto,
  ResetPasswordDto,
  SocialLoginDto,
  UpdateCustomerProfileDto,
  VerifyEmailDto,
} from './dto/customer-auth.dto';
import { CustomerAuthCodesService } from './customer-auth-codes.service';
import { SocialIdentityService } from './social-identity.service';
import { customerAccessSecret } from './customer-jwt.strategy';
import { err } from '../../common/i18n/translate';

export interface ClientContext {
  ip?: string;
  userAgent?: string;
}

export interface CustomerTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
}

@Injectable()
export class CustomerAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly codes: CustomerAuthCodesService,
    @Optional() private readonly social?: SocialIdentityService,
  ) {}

  async register(dto: RegisterCustomerDto, context: ClientContext = {}) {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.customer.findUnique({
      where: { email },
      select: { id: true },
    });
    // Existing rows (including guest customers created from admin orders)
    // are never claimed here: that would hand a stranger someone else's
    // order history. Such customers use forgot-password, which proves they
    // own the address. Guest-checkout orders are attached only once this
    // new account verifies its email (see verifyEmail).
    if (existing) {
      throw new ConflictException(err('auth.emailTaken'));
    }
    const customer = await this.prisma.customer.create({
      data: {
        email,
        name: dto.name.trim(),
        phone: dto.phone?.trim() || undefined,
        passwordHash: await argon2.hash(dto.password),
        lastLoginAt: new Date(),
        ...(await this.consent(dto)),
      },
    });
    // Registration never waits for (or fails on) the email.
    this.codes.issueInBackground(customer, 'EMAIL_VERIFICATION');
    return {
      customer: presentCustomer(customer),
      tokens: await this.issueTokens(customer.id, context),
    };
  }

  /**
   * Google or Apple sign-in; creates the account the first time. An existing
   * account with the same address is joined only because the provider
   * vouches for that address. If that account never confirmed it, someone
   * else may have made it: their password, sessions and devices are removed.
   */
  async socialLogin(dto: SocialLoginDto, context: ClientContext = {}) {
    if (!this.social)
      throw new BadRequestException(err('auth.socialUnavailable'));
    const identity = await this.social.verify(
      dto.provider,
      dto.idToken,
      dto.nonce,
    );
    const key = { provider: identity.provider, subject: identity.subject };
    const linked = await this.prisma.customerIdentity.findUnique({
      where: { provider_subject: key },
      include: { customer: true },
    });
    let customer = linked?.customer ?? null;
    let created = false;
    if (!customer) {
      const email = identity.verifiedEmail;
      if (!email) throw new BadRequestException(err('auth.socialEmailMissing'));
      const existing = await this.prisma.customer.findUnique({
        where: { email },
      });
      if (existing && existing.status !== 'ACTIVE')
        throw new UnauthorizedException(err('auth.accountSuspended'));
      const consent = existing ? {} : await this.consent(dto);
      customer = await this.prisma.$transaction(async (tx) => {
        if (!existing) {
          created = true;
          return tx.customer.create({
            data: {
              email,
              name: dto.name?.trim() || identity.name || email.split('@')[0],
              emailVerifiedAt: new Date(),
              identities: { create: key },
              ...consent,
            },
          });
        }
        const unproven = !existing.emailVerifiedAt;
        if (unproven) {
          await tx.customerRefreshToken.deleteMany({
            where: { customerId: existing.id },
          });
          await tx.devicePushToken.deleteMany({
            where: { customerId: existing.id },
          });
        }
        return tx.customer.update({
          where: { id: existing.id },
          data: {
            identities: { create: key },
            ...(unproven
              ? { emailVerifiedAt: new Date(), passwordHash: null }
              : {}),
          },
        });
      });
    }
    if (customer.status !== 'ACTIVE')
      throw new UnauthorizedException(err('auth.accountSuspended'));
    const updated = await this.prisma.customer.update({
      where: { id: customer.id },
      data: { lastLoginAt: new Date() },
    });
    if (updated.emailVerifiedAt)
      await this.attachGuestOrders(updated.id, updated.email);
    return {
      customer: presentCustomer(updated),
      tokens: await this.issueTokens(updated.id, context),
      /** True right after sign-up: show terms or welcome screens. */
      created,
    };
  }

  /** Consent and referral given at sign-up. */
  private async consent(dto: {
    marketingOptIn?: boolean;
    termsVersion?: number;
    referralCode?: string;
  }) {
    const code = dto.referralCode?.trim().toUpperCase();
    const referrer = code
      ? await this.prisma.customer.findFirst({
          where: { referralCode: code, status: 'ACTIVE' },
          select: { id: true },
        })
      : null;
    if (code && !referrer)
      throw new BadRequestException(err('referral.invalid'));
    return {
      ...(dto.marketingOptIn ? { marketingOptInAt: new Date() } : {}),
      ...(dto.termsVersion
        ? { termsAcceptedAt: new Date(), termsVersion: dto.termsVersion }
        : {}),
      ...(referrer ? { referredById: referrer.id } : {}),
    };
  }

  async login(email: string, password: string, context: ClientContext = {}) {
    const customer = await this.prisma.customer.findUnique({
      where: { email: email.toLowerCase().trim() },
    });
    if (
      !customer?.passwordHash ||
      !(await argon2.verify(customer.passwordHash, password))
    ) {
      throw new UnauthorizedException(err('auth.invalidCredentials'));
    }
    if (customer.status !== 'ACTIVE') {
      throw new UnauthorizedException(err('auth.accountSuspended'));
    }
    const updated = await this.prisma.customer.update({
      where: { id: customer.id },
      data: { lastLoginAt: new Date() },
    });
    if (updated.emailVerifiedAt) {
      await this.attachGuestOrders(updated.id, updated.email);
    }
    return {
      customer: presentCustomer(updated),
      tokens: await this.issueTokens(customer.id, context),
    };
  }

  async refresh(refreshToken: string, context: ClientContext = {}) {
    const { id, secret } = this.parseRefreshToken(refreshToken);
    const record = await this.prisma.customerRefreshToken.findUnique({
      where: { id },
    });
    if (!record || !(await argon2.verify(record.tokenHash, secret))) {
      throw new UnauthorizedException(err('auth.invalidRefreshToken'));
    }
    if (record.revokedAt) {
      // A rotated token was presented again: assume it leaked and end the
      // whole session family.
      await this.revokeFamily(record.familyId);
      throw new UnauthorizedException(err('auth.refreshTokenReuse'));
    }
    if (record.expiresAt <= new Date()) {
      throw new UnauthorizedException(err('auth.refreshTokenExpired'));
    }

    // Claim the token atomically so two concurrent refreshes cannot both
    // rotate it.
    const claimed = await this.prisma.customerRefreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count === 0) {
      await this.revokeFamily(record.familyId);
      throw new UnauthorizedException(err('auth.refreshTokenReuse'));
    }

    const customer = await this.prisma.customer.findUnique({
      where: { id: record.customerId },
    });
    if (!customer || customer.status !== 'ACTIVE') {
      throw new UnauthorizedException(err('auth.accountInactive'));
    }

    const tokens = await this.issueTokens(
      customer.id,
      context,
      record.familyId,
    );
    await this.prisma.customerRefreshToken.update({
      where: { id },
      data: { replacedByTokenId: tokens.refreshToken.split('.')[0] },
    });
    return { customer: presentCustomer(customer), tokens };
  }

  async logout(refreshToken: string) {
    const id = refreshToken.split('.')[0];
    if (isUuid(id)) {
      await this.prisma.customerRefreshToken.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { success: true };
  }

  /**
   * Emails a reset code and link if the address belongs to an active account.
   * Always answers the same, at the same speed, so it can't be used to find
   * out who has an account.
   */
  async forgotPassword(email: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { email: email.toLowerCase().trim() },
      select: { id: true, email: true, name: true, status: true },
    });
    if (customer?.status === 'ACTIVE') {
      this.codes.issueInBackground(customer, 'PASSWORD_RESET');
    }
    return { success: true };
  }

  /**
   * Sets a new password with the emailed code (plus email) or link token.
   * Every session is revoked and the customer is signed straight in. The
   * reset proves the customer owns the address, so it also verifies it.
   */
  async resetPassword(dto: ResetPasswordDto, context: ClientContext = {}) {
    let record: { customerId: string; email: string };
    if (dto.token) {
      record = await this.codes.consumeToken(dto.token, 'PASSWORD_RESET');
    } else if (dto.email && dto.code) {
      const owner = await this.prisma.customer.findUnique({
        where: { email: dto.email.toLowerCase().trim() },
        select: { id: true },
      });
      // Unknown emails fail exactly like wrong codes.
      if (!owner) throw new BadRequestException(err('auth.codeInvalid'));
      record = await this.codes.consumeCode(
        owner.id,
        'PASSWORD_RESET',
        dto.code,
      );
    } else {
      throw new BadRequestException(err('auth.codeOrTokenRequired'));
    }

    const current = await this.prisma.customer.findUnique({
      where: { id: record.customerId },
    });
    // The account was deleted or suspended after the email went out.
    if (
      !current ||
      current.status !== 'ACTIVE' ||
      current.email !== record.email
    ) {
      throw new BadRequestException(
        err(dto.token ? 'auth.linkInvalid' : 'auth.codeInvalid'),
      );
    }

    const passwordHash = await argon2.hash(dto.newPassword);
    const customer = await this.prisma.$transaction(async (tx) => {
      await tx.customerRefreshToken.updateMany({
        where: { customerId: current.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.customerAuthCode.updateMany({
        where: {
          customerId: current.id,
          purpose: 'PASSWORD_RESET',
          usedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      return tx.customer.update({
        where: { id: current.id },
        data: {
          passwordHash,
          emailVerifiedAt: current.emailVerifiedAt ?? new Date(),
          lastLoginAt: new Date(),
        },
      });
    });
    await this.attachGuestOrders(customer.id, customer.email);
    return {
      customer: presentCustomer(customer),
      tokens: await this.issueTokens(customer.id, context),
    };
  }

  /**
   * Confirms the email address with the code (signed in) or the link token
   * (no sign-in needed). Repeating it once verified is harmless. Guest
   * orders placed with this address are attached to the account.
   */
  async verifyEmail(dto: VerifyEmailDto, signedIn?: { id: string } | null) {
    let customerId: string;
    if (dto.token) {
      const row = await this.codes.findToken(dto.token);
      // A second tap on an already used link of a verified account: fine.
      if (row?.purpose === 'EMAIL_VERIFICATION' && row.usedAt) {
        const owner = await this.prisma.customer.findUnique({
          where: { id: row.customerId },
        });
        if (owner?.emailVerifiedAt && owner.email === row.email) {
          return { customer: presentCustomer(owner) };
        }
      }
      const record = await this.codes.consumeToken(
        dto.token,
        'EMAIL_VERIFICATION',
      );
      await this.markVerified(
        record.customerId,
        record.email,
        'auth.linkInvalid',
      );
      customerId = record.customerId;
    } else if (dto.code) {
      if (!signedIn) {
        throw new UnauthorizedException(err('auth.customerTokenRequired'));
      }
      const current = await this.prisma.customer.findUniqueOrThrow({
        where: { id: signedIn.id },
      });
      if (current.emailVerifiedAt)
        return { customer: presentCustomer(current) };
      const record = await this.codes.consumeCode(
        current.id,
        'EMAIL_VERIFICATION',
        dto.code,
      );
      await this.markVerified(current.id, record.email, 'auth.codeInvalid');
      customerId = current.id;
    } else {
      throw new BadRequestException(err('auth.codeOrTokenRequired'));
    }
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    await this.attachGuestOrders(customer.id, customer.email);
    return { customer: presentCustomer(customer) };
  }

  /** Sends a new confirmation email (at most once a minute). */
  async resendVerification(customerId: string) {
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
      select: { id: true, email: true, name: true, emailVerifiedAt: true },
    });
    if (customer.emailVerifiedAt) return { success: true, emailVerified: true };
    CustomerAuthCodesService.assertSent(
      await this.codes.issue(customer, 'EMAIL_VERIFICATION'),
    );
    return { success: true, emailVerified: false };
  }

  /**
   * Moves guest-checkout orders placed with this email into the account.
   * Only called once the account has proven it owns the address.
   */
  async attachGuestOrders(customerId: string, email: string) {
    const { count } = await this.prisma.order.updateMany({
      where: { customerId: null, guestEmail: email.toLowerCase() },
      data: { customerId },
    });
    return count;
  }

  private async markVerified(
    customerId: string,
    email: string,
    failure: 'auth.linkInvalid' | 'auth.codeInvalid',
  ) {
    // Only the address the code was sent to is verified; it must still be the account's.
    const updated = await this.prisma.customer.updateMany({
      where: { id: customerId, email, status: 'ACTIVE' },
      data: { emailVerifiedAt: new Date() },
    });
    if (updated.count === 0) throw new BadRequestException(err(failure));
  }

  async me(customerId: string) {
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    return presentCustomer(customer);
  }

  async updateProfile(customerId: string, dto: UpdateCustomerProfileDto) {
    const customer = await this.prisma.customer.update({
      where: { id: customerId },
      data: {
        name: dto.name?.trim(),
        phone: dto.phone === undefined ? undefined : dto.phone.trim() || null,
        avatarUrl: dto.avatarUrl,
        ...(dto.marketingOptIn === undefined
          ? {}
          : { marketingOptInAt: dto.marketingOptIn ? new Date() : null }),
      },
    });
    return presentCustomer(customer);
  }

  async updateAvatar(customerId: string, avatarUrl: string) {
    const customer = await this.prisma.customer.update({
      where: { id: customerId },
      data: { avatarUrl },
    });
    return presentCustomer(customer);
  }

  async changePassword(
    customerId: string,
    dto: ChangeCustomerPasswordDto,
    context: ClientContext = {},
  ) {
    await this.verifyPassword(customerId, dto.currentPassword);
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException(err('auth.passwordUnchanged'));
    }
    const customer = await this.prisma.$transaction(async (tx) => {
      await tx.customerRefreshToken.updateMany({
        where: { customerId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.customerAuthCode.updateMany({
        where: {
          customerId,
          purpose: 'PASSWORD_RESET',
          usedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      return tx.customer.update({
        where: { id: customerId },
        data: { passwordHash: await argon2.hash(dto.newPassword) },
      });
    });
    return {
      customer: presentCustomer(customer),
      tokens: await this.issueTokens(customerId, context),
    };
  }

  /**
   * Account deletion (required by App Store / Google Play for apps with
   * sign-up). Personal data is erased; orders are kept, detached from any
   * identifying details, for accounting.
   */
  async deleteAccount(customerId: string, dto: DeleteCustomerAccountDto) {
    await this.confirmOwner(customerId, dto);
    await this.prisma.$transaction([
      this.prisma.customerAddress.deleteMany({ where: { customerId } }),
      this.prisma.cartItem.deleteMany({ where: { customerId } }),
      this.prisma.wishlistItem.deleteMany({ where: { customerId } }),
      this.prisma.devicePushToken.deleteMany({ where: { customerId } }),
      this.prisma.customerRefreshToken.deleteMany({ where: { customerId } }),
      this.prisma.customerAuthCode.deleteMany({ where: { customerId } }),
      this.prisma.notification.deleteMany({ where: { customerId } }),
      this.prisma.customerIdentity.deleteMany({ where: { customerId } }),
      this.prisma.stockAlert.deleteMany({ where: { customerId } }),
      this.prisma.productView.deleteMany({ where: { customerId } }),
      this.prisma.loyaltyTransaction.deleteMany({ where: { customerId } }),
      this.prisma.supportTicket.deleteMany({ where: { customerId } }),
      this.prisma.couponRedemption.updateMany({
        where: { customerId },
        data: { email: '' },
      }),
      this.prisma.returnRequest.updateMany({
        where: { customerId },
        data: { comment: null, photos: [] },
      }),
      this.prisma.review.updateMany({
        where: { customerId },
        data: {
          customerName: 'Deleted customer',
          customerEmail: null,
          images: [],
        },
      }),
      this.prisma.customer.update({
        where: { id: customerId },
        data: {
          email: `deleted-${customerId}@deleted.invalid`,
          name: 'Deleted customer',
          phone: null,
          avatarUrl: null,
          passwordHash: null,
          emailVerifiedAt: null,
          stripeCustomerId: null,
          marketingOptInAt: null,
          loyaltyPoints: 0,
          referralCode: null,
          referredById: null,
          status: 'DEACTIVATED',
        },
      }),
    ]);
    return { success: true };
  }

  /** The password, or a fresh sign-in with an identity of this very account. */
  private async confirmOwner(
    customerId: string,
    dto: DeleteCustomerAccountDto,
  ) {
    if (dto.provider && dto.idToken && this.social) {
      const { provider, subject } = await this.social.verify(
        dto.provider,
        dto.idToken,
        dto.nonce,
      );
      const own = await this.prisma.customerIdentity.findFirst({
        where: { customerId, provider, subject },
        select: { id: true },
      });
      if (!own) throw new UnauthorizedException(err('auth.socialInvalid'));
      return;
    }
    await this.verifyPassword(customerId, dto.password ?? '');
  }

  private async verifyPassword(customerId: string, password: string) {
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
      select: { passwordHash: true },
    });
    if (
      !customer.passwordHash ||
      !(await argon2.verify(customer.passwordHash, password))
    ) {
      throw new UnauthorizedException(err('auth.passwordIncorrect'));
    }
  }

  private async revokeFamily(familyId: string) {
    await this.prisma.customerRefreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private parseRefreshToken(token: string) {
    const [id, secret] = token.split('.');
    if (!isUuid(id) || !secret) {
      throw new UnauthorizedException(err('auth.invalidRefreshToken'));
    }
    return { id, secret };
  }

  private async issueTokens(
    customerId: string,
    context: ClientContext,
    familyId = randomBytes(16).toString('hex'),
  ): Promise<CustomerTokens> {
    const accessTtl = this.seconds('JWT_ACCESS_TTL_SECONDS', 900);
    const refreshTtl = this.seconds(
      'JWT_REFRESH_TTL_SECONDS',
      60 * 60 * 24 * 30,
    );
    const secret = randomBytes(48).toString('base64url');
    const record = await this.prisma.customerRefreshToken.create({
      data: {
        customerId,
        familyId,
        tokenHash: await argon2.hash(secret),
        expiresAt: new Date(Date.now() + refreshTtl * 1000),
        createdByIp: context.ip,
        userAgent: context.userAgent,
      },
    });
    return {
      accessToken: await this.jwt.signAsync(
        { sub: customerId, typ: 'customer' },
        { secret: customerAccessSecret(this.config), expiresIn: accessTtl },
      ),
      refreshToken: `${record.id}.${secret}`,
      accessTokenExpiresAt: new Date(
        Date.now() + accessTtl * 1000,
      ).toISOString(),
    };
  }

  private seconds(key: string, fallback: number) {
    const value = Number(this.config.get<string>(key));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }
}
