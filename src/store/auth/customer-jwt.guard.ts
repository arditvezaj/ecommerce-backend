import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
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
