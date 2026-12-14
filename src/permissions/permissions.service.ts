import { Injectable } from '@nestjs/common';
import type { PermissionAction, PermissionModule } from '../common/constants';
import type { PermissionMap } from '../common/types';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PermissionsService {
  constructor(private readonly prisma: PrismaService) {}

  hasPermission(
    permissions: PermissionMap,
    module: PermissionModule,
    action: PermissionAction,
  ) {
    const modulePermissions = permissions[module] ?? {};
    return Boolean(modulePermissions.manage || modulePermissions[action]);
  }

  async resolveEffectivePermissions(userId: string): Promise<PermissionMap> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        role: true,
        permissionOverrides: true,
      },
    });

    const rolePermissions = this.asPermissionMap(user.role.permissions);
    const customPermissions = this.asPermissionMap(user.customPermissions);
    const effective = this.merge(rolePermissions, customPermissions);

    for (const override of user.permissionOverrides) {
      const module = override.module as PermissionModule;
      const action = override.action as PermissionAction;
      effective[module] ??= {};
      effective[module][action] = override.effect === 'ALLOW';
    }

    return effective;
  }

  merge(...maps: PermissionMap[]): PermissionMap {
    const merged: PermissionMap = {};
    for (const map of maps) {
      for (const [module, actions] of Object.entries(map)) {
        const typedModule = module as PermissionModule;
        merged[typedModule] ??= {};
        Object.assign(merged[typedModule], actions);
      }
    }
    return merged;
  }

  asPermissionMap(value: unknown): PermissionMap {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {};
    }

    return value;
  }
}
