import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  PERMISSIONS_KEY,
  RequiredPermission,
} from '../decorators/permissions.decorator';
import type { RequestWithContext } from '../types';
import { PermissionsService } from '../../permissions/permissions.service';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissionsService: PermissionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required =
      this.reflector.getAllAndOverride<RequiredPermission[]>(PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    if (required.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('No authenticated user was found.');
    }

    const permissions =
      user.permissions ??
      (await this.permissionsService.resolveEffectivePermissions(user.id));

    const allowed = required.every((permission) =>
      this.permissionsService.hasPermission(
        permissions,
        permission.module,
        permission.action,
      ),
    );

    if (!allowed) {
      throw new ForbiddenException(
        'You do not have permission for this action.',
      );
    }

    return true;
  }
}
