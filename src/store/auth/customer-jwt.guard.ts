import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

export const CUSTOMER_JWT = 'customer-jwt';

@Injectable()
export class CustomerJwtGuard extends AuthGuard(CUSTOMER_JWT) {
  handleRequest<TUser>(err: unknown, user: TUser | false) {
    if (err || !user) {
      throw new UnauthorizedException(
        'A valid customer access token is required.',
      );
    }
    return user;
  }
}
