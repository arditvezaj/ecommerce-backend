import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { PermissionsService } from '../permissions/permissions.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRoleDto, RoleQueryDto, UpdateRoleDto } from './dto/role.dto';
import { err } from '../common/i18n/translate';

const SORT_FIELDS = {
  name: 'name',
  system: 'system',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  users: (direction: 'asc' | 'desc') => ({ users: { _count: direction } }),
};

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly permissions: PermissionsService,
  ) {}

  async list(query: RoleQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.RoleWhereInput = {
      OR: search ? [{ name: search }, { description: search }] : undefined,
    };
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.role.findMany({
        where,
        include: { _count: { select: { users: true } } },
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.role.count({ where }),
    ]);
    return collectionResponse(
      data.map((role) => this.present(role)),
      totalItems,
      query,
    );
  }

  async get(id: string) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    if (!role) throw new NotFoundException(err('role.notFound'));
    return this.present(role);
  }

  async create(dto: CreateRoleDto, audit: AuditLogInput) {
    const role = await this.prisma.role.create({
      data: {
        name: dto.name.trim(),
        description: dto.description,
        permissions: this.permissions.asPermissionMap(dto.permissions ?? {}),
        // System roles are seeded; they cannot be created through the API.
        system: false,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'roles',
      targetId: role.id,
      targetLabel: role.name,
    });
    return this.present(role);
  }

  async update(id: string, dto: UpdateRoleDto, audit: AuditLogInput) {
    const existing = await this.prisma.role.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(err('role.notFound'));
    const name = dto.name?.trim();
    if (existing.system && name !== undefined && name !== existing.name) {
      throw new ConflictException(err('role.systemRename'));
    }

    const role = await this.prisma.role.update({
      where: { id },
      data: {
        name,
        description: dto.description,
        permissions:
          dto.permissions !== undefined
            ? (this.permissions.asPermissionMap(
                dto.permissions,
              ) as Prisma.InputJsonValue)
            : undefined,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'roles',
      targetId: role.id,
      targetLabel: role.name,
    });
    return this.present(role);
  }

  async delete(id: string, audit: AuditLogInput) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    if (!role) throw new NotFoundException(err('role.notFound'));
    if (role.system) throw new ConflictException(err('role.systemDelete'));
    if (role._count.users > 0) throw new ConflictException(err('role.inUse'));
    await this.prisma.role.delete({ where: { id } });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'roles',
      targetId: id,
      targetLabel: role.name,
    });
    return { success: true, count: 1, affectedIds: [id], skippedIds: [] };
  }

  /** `permissions` uses the dashboard's action-list form; `permissionMap` the boolean form. */
  present(role: Role & { _count?: { users: number } }) {
    return {
      ...role,
      description: role.description ?? '',
      permissions: this.permissions.toActionLists(role.permissions),
      permissionMap: this.permissions.asPermissionMap(role.permissions),
      userCount: role._count?.users,
    };
  }
}
