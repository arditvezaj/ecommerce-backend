import { SetMetadata } from '@nestjs/common';
import type { PermissionAction, PermissionModule } from '../constants';

export const PERMISSIONS_KEY = 'required_permissions';

export interface RequiredPermission {
  module: PermissionModule;
  action: PermissionAction;
}

export const RequirePermissions = (
  module: PermissionModule,
  action: PermissionAction,
) =>
  SetMetadata(PERMISSIONS_KEY, [
    { module, action },
  ] satisfies RequiredPermission[]);
