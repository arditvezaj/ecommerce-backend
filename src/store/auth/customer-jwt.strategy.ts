import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { adminAccessSecret } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { isUuid, type AuthenticatedCustomer } from '../common/store.types';
import { CUSTOMER_JWT } from './customer-jwt.guard';
import { err } from '../../common/i18n/translate';

interface CustomerJwtPayload {
  sub: string;
  typ?: string;
}

export const customerAccessSecret = (config: ConfigService) =>
  config.get<string>('JWT_CUSTOMER_ACCESS_SECRET') || adminAccessSecret(config);

/**
 * Validates mobile customer access tokens. Only tokens minted for customers
 * (`typ: 'customer'`) are accepted, so admin tokens can never act on store
 * routes even when both share a signing secret.
 */
@Injectable()
export class CustomerJwtStrategy extends PassportStrategy(
  Strategy,
  CUSTOMER_JWT,
) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: customerAccessSecret(config),
    });
  }

  async validate(payload: CustomerJwtPayload): Promise<AuthenticatedCustomer> {
    if (payload.typ !== 'customer' || !isUuid(payload.sub)) {
      throw new UnauthorizedException(err('auth.customerTokenRequired'));
    }
    const customer = await this.prisma.customer.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        emailVerifiedAt: true,
      },
    });
    if (!customer || customer.status !== 'ACTIVE') {
      throw new UnauthorizedException(err('auth.accountInactive'));
    }
    return {
      id: customer.id,
      email: customer.email,
      name: customer.name,
      emailVerified: Boolean(customer.emailVerifiedAt),
    };
  }
}
