import type { Request } from 'express';
import type { PermissionAction, PermissionModule } from './constants';

export type PermissionMap = Partial<
  Record<PermissionModule, Partial<Record<PermissionAction, boolean>>>
>;

export interface AuthenticatedUser {
  id: string;
  email: string;
  roleId: string;
  roleName: string;
  permissions: PermissionMap;
}

export interface RequestWithContext extends Request {
  requestId?: string;
  user?: AuthenticatedUser;
}

export interface CollectionMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface CollectionResponse<T> {
  data: T[];
  meta: CollectionMeta;
}

export interface ExportResponse {
  content: string;
  filename: string;
  mimeType: 'text/csv';
}
