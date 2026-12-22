import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { Prisma, UserStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import {
  PERMISSION_MODULES,
  type PermissionAction,
  type PermissionModule,
} from '../common/constants';
import type { PermissionMap } from '../common/types';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { PermissionsService } from '../permissions/permissions.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateUserDto,
  UpdatePermissionOverridesDto,
  UpdateProfileDto,
  UpdateUserDto,
  UpdateUserStatusDto,
  UserQueryDto,
} from './dto/user.dto';
import { err, invalid, t } from '../common/i18n/translate';

const SORT_FIELDS = {
  name: 'name',
  email: 'email',
  roleName: (direction: 'asc' | 'desc') => ({ role: { name: direction } }),
  accountStatus: 'status',
  status: 'status',
  lastLoginAt: 'lastLoginAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
};

const MODULE_SET = new Set<string>(PERMISSION_MODULES);

type UserWithRelations = Prisma.UserGetPayload<{
  include: {
    role: true;
    permissionOverrides: true;
    activityHistory: true;
  };
}>;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly permissions: PermissionsService,
  ) {}

  async list(query: UserQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.UserWhereInput = {
      status: this.toStatus(query.status),
      roleId: query.roleId,
      OR: search
        ? [{ email: search }, { name: search }, { phone: search }]
        : undefined,
    };
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        include: this.include,
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.user.count({ where }),
    ]);
    return collectionResponse(
      rows.map((row) => this.present(row)),
      totalItems,
      query,
    );
  }

  async get(id: string) {
    return this.present(await this.load(id));
  }

  async create(dto: CreateUserDto, audit: AuditLogInput) {
    const role = await this.resolveRole(dto.roleId, dto.roleName ?? 'Worker');
    const temporaryPassword = dto.password
      ? undefined
      : randomBytes(12).toString('base64url');
    const user = await this.prisma.user.create({
      data: {
        email: dto.email.toLowerCase().trim(),
        name: dto.name.trim(),
        phone: dto.phone,
        avatarUrl: dto.avatarUrl,
        status: this.toStatus(dto.status),
        passwordHash: await argon2.hash(dto.password ?? temporaryPassword!),
        roleId: role.id,
      },
      include: this.include,
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'users',
      targetId: user.id,
      targetLabel: user.email,
      metadata: { temporaryPassword: Boolean(temporaryPassword) },
    });
    const presented: ReturnType<UsersService['present']> & {
      temporaryPassword?: string;
    } = this.present(user);
    if (temporaryPassword) presented.temporaryPassword = temporaryPassword;
    return presented;
  }

  async update(id: string, dto: UpdateUserDto, audit: AuditLogInput) {
    await this.load(id);
    const status = this.toStatus(dto.status);
    if (status) this.assertNotSelfLockout(id, status, audit.actorId);
    const roleId =
      dto.roleId ??
      (dto.roleName
        ? (await this.resolveRole(undefined, dto.roleName)).id
        : undefined);

    const user = await this.prisma.user.update({
      where: { id },
      data: {
        email: dto.email?.toLowerCase().trim(),
        name: dto.name?.trim(),
        phone: dto.phone,
        avatarUrl: dto.avatarUrl,
        roleId,
        status,
        customPermissions:
          dto.customPermissions !== undefined
            ? (this.permissions.asPermissionMap(
                dto.customPermissions,
              ) as Prisma.InputJsonValue)
            : undefined,
      },
      include: this.include,
    });
    if (status && status !== 'ACTIVE') await this.revokeSessions(id);
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'users',
      targetId: user.id,
      targetLabel: user.email,
    });
    return this.present(user);
  }

  async updateStatus(
    id: string,
    dto: UpdateUserStatusDto,
    audit: AuditLogInput,
  ) {
    const status = this.toStatus(dto.status)!;
    this.assertNotSelfLockout(id, status, audit.actorId);
    const user = await this.prisma.user.update({
      where: { id },
      data: { status },
      include: this.include,
    });
    if (status !== 'ACTIVE') await this.revokeSessions(id);
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'users',
      targetId: user.id,
      targetLabel: user.email,
      metadata: { status: status.toLowerCase() },
    });
    return this.present(user);
  }

  async updatePermissionOverrides(
    id: string,
    dto: UpdatePermissionOverridesDto,
    audit: AuditLogInput,
  ) {
    const user = await this.load(id);
    const overrides = this.dedupeOverrides(dto.overrides);

    if (audit.actorId === id) {
      const effective = this.effectivePermissions(user, overrides);
      if (!this.permissions.hasPermission(effective, 'permissions', 'manage')) {
        throw new ForbiddenException(err('user.cannotRemoveOwnPermission'));
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.userPermissionOverride.deleteMany({ where: { userId: id } });
      if (overrides.length) {
        await tx.userPermissionOverride.createMany({
          data: overrides.map((override) => ({ userId: id, ...override })),
        });
      }
      await this.audit.write(
        {
          ...audit,
          action: 'manage',
          module: 'permissions',
          targetId: id,
          targetLabel: user.email,
          metadata: { count: overrides.length },
        },
        tx,
      );
      return tx.user.findUniqueOrThrow({
        where: { id },
        include: this.include,
      });
    });

    return this.present(updated);
  }

  async getProfile(id: string) {
    return this.get(id);
  }

  async updateProfile(id: string, dto: UpdateProfileDto, audit: AuditLogInput) {
    const current = await this.load(id);
    if (dto.password) {
      if (!dto.currentPassword) {
        throw new BadRequestException(
          invalid([t('auth.currentPasswordRequired')]),
        );
      }
      if (!(await argon2.verify(current.passwordHash, dto.currentPassword))) {
        throw new UnauthorizedException(err('auth.currentPasswordIncorrect'));
      }
    }

    const user = await this.prisma.user.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        email: dto.email?.toLowerCase().trim(),
        phone: dto.phone,
        avatarUrl: dto.avatarUrl,
        passwordHash: dto.password
          ? await argon2.hash(dto.password)
          : undefined,
      },
      include: this.include,
    });
    if (dto.password) await this.revokeSessions(id);
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'profile',
      targetId: id,
      targetLabel: user.email,
      metadata: { passwordChanged: Boolean(dto.password) },
    });
    return this.present(user);
  }

  private async load(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: this.include,
    });
    if (!user) throw new NotFoundException(err('user.notFound'));
    return user;
  }

  private assertNotSelfLockout(
    id: string,
    status: UserStatus,
    actorId?: string,
  ) {
    if (actorId === id && status !== 'ACTIVE') {
      throw new ConflictException(err('user.cannotDeactivateSelf'));
    }
  }

  private revokeSessions(userId: string) {
    return this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async resolveRole(roleId?: string, roleName = 'Worker') {
    const role = roleId
      ? await this.prisma.role.findUnique({ where: { id: roleId } })
      : await this.prisma.role.findUnique({ where: { name: roleName } });
    if (!role) {
      throw new BadRequestException(invalid([t('role.invalid')]));
    }
    return role;
  }

  private toStatus(status?: string) {
    return status ? (status.toUpperCase() as UserStatus) : undefined;
  }

  private dedupeOverrides(
    overrides: UpdatePermissionOverridesDto['overrides'],
  ) {
    const byKey = new Map<
      string,
      { module: string; action: string; effect: 'ALLOW' | 'DENY' }
    >();
    for (const override of overrides) {
      byKey.set(`${override.module}:${override.action}`, {
        module: override.module,
        action: override.action,
        effect: override.effect.toUpperCase() as 'ALLOW' | 'DENY',
      });
    }
    return [...byKey.values()];
  }

  /** Same resolution as PermissionsService, computed from loaded relations. */
  private effectivePermissions(
    user: UserWithRelations,
    overrides: Array<{
      module: string;
      action: string;
      effect: string;
    }> = user.permissionOverrides,
  ): PermissionMap {
    const effective = this.permissions.merge(
      this.permissions.asPermissionMap(user.role.permissions),
      this.permissions.asPermissionMap(user.customPermissions),
    );
    for (const override of overrides) {
      const module = override.module as PermissionModule;
      effective[module] ??= {};
      effective[module][override.action as PermissionAction] =
        override.effect === 'ALLOW';
    }
    return effective;
  }

  present(user: UserWithRelations) {
    // Credentials never leave the API.
    const {
      passwordHash: _passwordHash,
      totpSecret: _totpSecret,
      totpLastStep: _totpLastStep,
      recoveryCodes: _recoveryCodes,
      ...safe
    } = user;
    const status = String(user.status).toLowerCase();
    const customPermissionMap = this.permissions.asPermissionMap(
      user.customPermissions,
    );
    const overrideKeys = new Set(
      user.permissionOverrides.map((o) => `${o.module}:${o.action}`),
    );
    const customPermissions = [
      ...user.permissionOverrides.map((override) => ({
        module: override.module,
        action: override.action,
        effect: override.effect.toLowerCase(),
      })),
      ...Object.entries(customPermissionMap).flatMap(([module, actions]) =>
        Object.entries(actions ?? {})
          .filter(([action]) => !overrideKeys.has(`${module}:${action}`))
          .map(([action, enabled]) => ({
            module,
            action,
            effect: enabled ? 'allow' : 'deny',
          })),
      ),
    ];

    return {
      ...safe,
      status,
      accountStatus: status,
      twoFactorEnabled: Boolean(user.totpEnabledAt),
      roleName: user.role?.name,
      customPermissions,
      customPermissionMap,
      effectivePermissions: this.effectivePermissions(user),
      activityHistory: user.activityHistory.map((activity) => {
        const metadata =
          activity.metadata && typeof activity.metadata === 'object'
            ? (activity.metadata as Record<string, unknown>)
            : {};
        const prefix = activity.action.split('.')[0];
        const module =
          typeof metadata.module === 'string' && MODULE_SET.has(metadata.module)
            ? metadata.module
            : MODULE_SET.has(prefix)
              ? prefix
              : 'dashboard';
        return { ...activity, module, happenedAt: activity.createdAt };
      }),
    };
  }

  private readonly include = {
    role: true,
    permissionOverrides: true,
    activityHistory: { orderBy: { createdAt: 'desc' as const }, take: 20 },
  };
}
