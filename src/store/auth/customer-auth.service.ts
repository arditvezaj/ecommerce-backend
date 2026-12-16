import {
  BadRequestException,
  ConflictException,
  Injectable,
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
  RegisterCustomerDto,
  UpdateCustomerProfileDto,
} from './dto/customer-auth.dto';
import { customerAccessSecret } from './customer-jwt.strategy';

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
  ) {}

  async register(dto: RegisterCustomerDto, context: ClientContext = {}) {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.customer.findUnique({
      where: { email },
      select: { id: true },
    });
    // Existing rows (including guest customers created from admin orders)
    // are never claimed here: without email verification that would hand a
    // stranger someone else's order history.
    if (existing) {
      throw new ConflictException('An account with this email already exists.');
    }
    const customer = await this.prisma.customer.create({
      data: {
        email,
        name: dto.name.trim(),
        phone: dto.phone?.trim() || undefined,
        passwordHash: await argon2.hash(dto.password),
        lastLoginAt: new Date(),
      },
    });
    return {
      customer: presentCustomer(customer),
      tokens: await this.issueTokens(customer.id, context),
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
      throw new UnauthorizedException('Invalid email or password.');
    }
    if (customer.status !== 'ACTIVE') {
      throw new UnauthorizedException(
        'The account is suspended or deactivated.',
      );
    }
    const updated = await this.prisma.customer.update({
      where: { id: customer.id },
      data: { lastLoginAt: new Date() },
    });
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
      throw new UnauthorizedException('Invalid refresh token.');
    }
    if (record.revokedAt) {
      // A rotated token was presented again: assume it leaked and end the
      // whole session family.
      await this.revokeFamily(record.familyId);
      throw new UnauthorizedException('Refresh token reuse detected.');
    }
    if (record.expiresAt <= new Date()) {
      throw new UnauthorizedException('Refresh token expired.');
    }

    // Claim the token atomically so two concurrent refreshes cannot both
    // rotate it.
    const claimed = await this.prisma.customerRefreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count === 0) {
      await this.revokeFamily(record.familyId);
      throw new UnauthorizedException('Refresh token reuse detected.');
    }

    const customer = await this.prisma.customer.findUnique({
      where: { id: record.customerId },
    });
    if (!customer || customer.status !== 'ACTIVE') {
      throw new UnauthorizedException('The account is not active.');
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
      throw new BadRequestException(
        'The new password must differ from the current one.',
      );
    }
    const customer = await this.prisma.$transaction(async (tx) => {
      await tx.customerRefreshToken.updateMany({
        where: { customerId, revokedAt: null },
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
  async deleteAccount(customerId: string, password: string) {
    await this.verifyPassword(customerId, password);
    await this.prisma.$transaction([
      this.prisma.customerAddress.deleteMany({ where: { customerId } }),
      this.prisma.cartItem.deleteMany({ where: { customerId } }),
      this.prisma.wishlistItem.deleteMany({ where: { customerId } }),
      this.prisma.devicePushToken.deleteMany({ where: { customerId } }),
      this.prisma.customerRefreshToken.deleteMany({ where: { customerId } }),
      this.prisma.notification.deleteMany({ where: { customerId } }),
      this.prisma.review.updateMany({
        where: { customerId },
        data: { customerName: 'Deleted customer', customerEmail: null },
      }),
      this.prisma.customer.update({
        where: { id: customerId },
        data: {
          email: `deleted-${customerId}@deleted.invalid`,
          name: 'Deleted customer',
          phone: null,
          avatarUrl: null,
          passwordHash: null,
          status: 'DEACTIVATED',
        },
      }),
    ]);
    return { success: true };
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
      throw new UnauthorizedException('The password is incorrect.');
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
      throw new UnauthorizedException('Invalid refresh token.');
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
