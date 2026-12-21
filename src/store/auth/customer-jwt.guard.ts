import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { err } from '../../common/i18n/translate';

export const CUSTOMER_JWT = 'customer-jwt';

@Injectable()
export class CustomerJwtGuard extends AuthGuard(CUSTOMER_JWT) {
  handleRequest<TUser>(error: unknown, user: TUser | false) {
    if (error || !user) {
      throw new UnauthorizedException(err('auth.customerTokenRequired'));
    }
    return user;
  }
}

/**
 * For routes that work signed in or not: without an Authorization header the
 * request goes through anonymously (no user); with one, the token must be valid.
 */
@Injectable()
export class OptionalCustomerJwtGuard extends AuthGuard(CUSTOMER_JWT) {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request.headers.authorization) return true;
    return super.canActivate(context);
  }

  handleRequest<TUser>(error: unknown, user: TUser | false) {
    if (error || !user) {
      throw new UnauthorizedException(err('auth.customerTokenRequired'));
    }
    return user;
  }
}
