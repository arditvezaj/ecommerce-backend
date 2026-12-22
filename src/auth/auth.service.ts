import { Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionsService } from '../permissions/permissions.service';
import type { AuthTokens, AuthUserResponse } from './auth.types';
import { err } from '../common/i18n/translate';
import { adminAccessSecret } from '../config/env';
import { AccountSecurityService } from './account-security.service';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly permissions: PermissionsService,
    @Optional() private readonly security?: AccountSecurityService,
  ) {}

  async login(
    email: string,
    password: string,
    context: { ip?: string; userAgent?: string } = {},
    twoFactorCode?: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
      include: {
        role: true,
        activityHistory: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });

    if (!user || !(await argon2.verify(user.passwordHash, password))) {
      throw new UnauthorizedException(err('auth.invalidCredentials'));
    }

    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedException(err('auth.accountSuspended'));
    }
    // Only after the password was right, so this never reveals accounts.
    await this.security?.assertSecondFactor(user, twoFactorCode);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await this.prisma.userActivity.create({
      data: {
        userId: user.id,
        action: 'auth.login',
        metadata: { ip: context.ip, userAgent: context.userAgent },
      },
    });

    return {
      user: await this.toUserResponse(user.id),
      tokens: await this.issueTokens(user.id, context),
    };
  }

  async refresh(
    refreshToken: string,
    context: { ip?: string; userAgent?: string } = {},
  ) {
    const current = await this.verifyRefreshToken(refreshToken);
    const user = await this.prisma.user.findUnique({
      where: { id: current.userId },
      include: { role: true },
    });

    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException(err('auth.accountInactive'));
    }

    const tokens = await this.issueTokens(user.id, context, current.familyId);
    const newTokenId = this.getRefreshTokenId(tokens.refreshToken);

    await this.prisma.refreshToken.update({
      where: { id: current.id },
      data: {
        revokedAt: new Date(),
        replacedByTokenId: newTokenId,
      },
    });

    return {
      user: await this.toUserResponse(user.id),
      tokens,
    };
  }

  async logout(refreshToken: string) {
    const id = this.getRefreshTokenId(refreshToken);
    if (!id) return { success: true };

    await this.prisma.refreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    return { success: true };
  }

  async me(userId: string) {
    return this.toUserResponse(userId);
  }

  async toUserResponse(userId: string): Promise<AuthUserResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        role: true,
        activityHistory: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });

    const customPermissions = this.permissions.asPermissionMap(
      user.customPermissions,
    );

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      phone: user.phone,
      status: user.status.toLowerCase(),
      roleId: user.roleId,
      roleName: user.role.name,
      twoFactorEnabled: Boolean(user.totpEnabledAt),
      customPermissions,
      effectivePermissions: await this.permissions.resolveEffectivePermissions(
        user.id,
      ),
      activityHistory: user.activityHistory,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private async issueTokens(
    userId: string,
    context: { ip?: string; userAgent?: string },
    familyId = randomBytes(16).toString('hex'),
  ): Promise<AuthTokens> {
    const accessTtlSeconds = this.getSeconds('JWT_ACCESS_TTL_SECONDS', 900);
    const refreshTtlSeconds = this.getSeconds(
      'JWT_REFRESH_TTL_SECONDS',
      60 * 60 * 24 * 30,
    );
    const expiresAt = new Date(Date.now() + accessTtlSeconds * 1000);
    const refreshSecret = randomBytes(48).toString('base64url');

    const refreshRecord = await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: await argon2.hash(refreshSecret),
        expiresAt: new Date(Date.now() + refreshTtlSeconds * 1000),
        createdByIp: context.ip,
        userAgent: context.userAgent,
      },
    });

    return {
      accessToken: await this.jwtService.signAsync(
        { sub: userId, typ: 'admin' },
        {
          secret: adminAccessSecret(this.config),
          expiresIn: accessTtlSeconds,
        },
      ),
      refreshToken: `${refreshRecord.id}.${refreshSecret}`,
      accessTokenExpiresAt: expiresAt.toISOString(),
    };
  }

  private async verifyRefreshToken(token: string) {
    const id = this.getRefreshTokenId(token);
    const secret = token.split('.')[1];

    if (!id || !secret) {
      throw new UnauthorizedException(err('auth.invalidRefreshToken'));
    }

    const record = await this.prisma.refreshToken.findUnique({ where: { id } });
    const valid =
      record &&
      !record.revokedAt &&
      record.expiresAt.getTime() > Date.now() &&
      (await argon2.verify(record.tokenHash, secret));

    if (!valid || !record) {
      throw new UnauthorizedException(err('auth.invalidRefreshToken'));
    }

    return record;
  }

  private getRefreshTokenId(token: string) {
    const id = token.includes('.') ? token.split('.')[0] : undefined;
    // Ids are UUID columns; anything else (e.g. a stale mock-mode token) would
    // make Prisma throw a 500 instead of the 401 the client expects.
    return id && UUID_PATTERN.test(id) ? id : undefined;
  }

  private getSeconds(key: string, fallback: number) {
    const value = Number(this.config.get<string>(key));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }
}
