import {
  PERMISSION_ACTIONS,
  PERMISSION_MODULES,
  type PermissionAction,
  type PermissionModule,
} from '../common/constants';
import type { PermissionMap } from '../common/types';

const mapFrom = (
  modules: readonly PermissionModule[],
  actions: readonly PermissionAction[],
) =>
  modules.reduce<PermissionMap>((acc, module) => {
    acc[module] = actions.reduce<Record<string, boolean>>((inner, action) => {
      inner[action] = true;
      return inner;
    }, {});
    return acc;
  }, {});

export const ADMIN_PERMISSIONS = mapFrom(
  PERMISSION_MODULES,
  PERMISSION_ACTIONS,
);

export const MANAGER_PERMISSIONS: PermissionMap = {
  ...mapFrom(PERMISSION_MODULES, [
    'view',
    'create',
    'update',
    'approve',
    'export',
  ]),
  users: { view: true, update: true },
  roles: { view: true },
  permissions: { view: true },
  settings: { view: true, update: true },
  reports: { view: true, export: true },
  support: { view: true, create: true, update: true },
  content: { view: true, create: true, update: true },
};

export const WORKER_PERMISSIONS: PermissionMap = {
  dashboard: { view: true },
  products: { view: true, update: true },
  categories: { view: true },
  inventory: { view: true, update: true },
  orders: { view: true, update: true },
  profile: { view: true, update: true },
  reviews: { view: true, approve: true },
  notifications: { view: true, update: true },
  support: { view: true, update: true },
};

/**
 * Read-only staff: can look up orders, products and stock (staff app) but
 * change nothing. Grant extra actions via per-user overrides.
 */
export const INTERN_PERMISSIONS: PermissionMap = {
  orders: { view: true },
  products: { view: true },
  inventory: { view: true },
  profile: { view: true, update: true },
  notifications: { view: true, update: true },
};

export const ROLE_PERMISSION_MATRIX: Record<string, PermissionMap> = {
  Intern: INTERN_PERMISSIONS,
  Worker: WORKER_PERMISSIONS,
  Manager: MANAGER_PERMISSIONS,
  Administrator: ADMIN_PERMISSIONS,
};
