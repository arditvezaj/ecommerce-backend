import type { PermissionMap } from '../common/types';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
}

export interface AuthUserResponse {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  phone?: string | null;
  status: string;
  roleId: string;
  roleName: string;
  twoFactorEnabled: boolean;
  customPermissions: PermissionMap;
  effectivePermissions: PermissionMap;
  activityHistory?: unknown[];
  createdAt?: Date;
  updatedAt?: Date;
}
