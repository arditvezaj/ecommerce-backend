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

  /**
   * Normalizes a stored or client-supplied permission map. Accepts both the
   * canonical boolean form (`{ products: { view: true } }`) and the action
   * list form used by the admin dashboard (`{ products: ['view'] }`).
   */
  asPermissionMap(value: unknown): PermissionMap {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {};
    }

    const map: PermissionMap = {};
    for (const [module, actions] of Object.entries(
      value as Record<string, unknown>,
    )) {
      const typedModule = module as PermissionModule;
      if (Array.isArray(actions)) {
        map[typedModule] = Object.fromEntries(
          actions
            .filter((action): action is string => typeof action === 'string')
            .map((action) => [action, true]),
        );
      } else if (actions && typeof actions === 'object') {
        map[typedModule] = Object.fromEntries(
          Object.entries(actions as Record<string, unknown>)
            .filter(([, enabled]) => typeof enabled === 'boolean')
            .map(([action, enabled]) => [action, enabled as boolean]),
        );
      }
    }
    return map;
  }

  /** Converts a permission map to the action-list form: `{ products: ['view'] }`. */
  toActionLists(value: unknown): Record<string, PermissionAction[]> {
    const map = this.asPermissionMap(value);
    return Object.fromEntries(
      Object.entries(map).map(([module, actions]) => [
        module,
        Object.entries(actions ?? {})
          .filter(([, enabled]) => enabled)
          .map(([action]) => action as PermissionAction),
      ]),
    );
  }
}
