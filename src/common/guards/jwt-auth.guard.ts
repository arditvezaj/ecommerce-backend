import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { err } from '../i18n/translate';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  canActivate(context: ExecutionContext) {
    return super.canActivate(context);
  }

  handleRequest<TUser>(error: unknown, user: TUser | false) {
    if (error || !user) {
      throw new UnauthorizedException(err('auth.accessTokenRequired'));
    }

    return user;
  }
}
