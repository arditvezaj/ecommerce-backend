import { Injectable, NotFoundException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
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
      status: query.status?.toUpperCase() as any,
      roleId: query.roleId,
      OR: search
        ? [{ email: search }, { name: search }, { phone: search }]
        : undefined,
    };
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        include: this.include,
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
        ...toSkipTake(query),
      }),
      this.prisma.user.count({ where }),
    ]);
    return collectionResponse(
      await Promise.all(rows.map((row) => this.present(row))),
      totalItems,
      query,
    );
  }

  async create(dto: CreateUserDto, audit: AuditLogInput) {
    const role = await this.resolveRole(dto.roleId, dto.roleName);
    const user = await this.prisma.user.create({
      data: {
        email: dto.email.toLowerCase().trim(),
        name: dto.name.trim(),
        phone: dto.phone,
        avatarUrl: dto.avatarUrl,
        passwordHash: await argon2.hash(dto.password),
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
    });
    return this.present(user);
  }

  async update(id: string, dto: UpdateUserDto, audit: AuditLogInput) {
    const user = await this.prisma.user.update({
      where: { id },
      data: {
        email: dto.email?.toLowerCase().trim(),
        name: dto.name?.trim(),
        phone: dto.phone,
        avatarUrl: dto.avatarUrl,
        roleId: dto.roleId,
        customPermissions: dto.customPermissions as
          Prisma.InputJsonValue | undefined,
      },
      include: this.include,
    });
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
    const user = await this.prisma.user.update({
      where: { id },
      data: { status: dto.status.toUpperCase() as any },
      include: this.include,
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'users',
      targetId: user.id,
      targetLabel: user.email,
      metadata: { status: dto.status },
    });
    return this.present(user);
  }

  async updatePermissionOverrides(
    id: string,
    dto: UpdatePermissionOverridesDto,
    audit: AuditLogInput,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found.');

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.userPermissionOverride.deleteMany({ where: { userId: id } });
      if (dto.overrides.length) {
        await tx.userPermissionOverride.createMany({
          data: dto.overrides.map((override) => ({
            userId: id,
            module: override.module,
            action: override.action,
            effect: override.effect.toUpperCase() as any,
          })),
        });
      }
      await this.audit.write(
        {
          ...audit,
          action: 'manage',
          module: 'permissions',
          targetId: id,
          targetLabel: user.email,
          metadata: { count: dto.overrides.length },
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

  async updateProfile(id: string, dto: UpdateProfileDto, audit: AuditLogInput) {
    const user = await this.prisma.user.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        phone: dto.phone,
        avatarUrl: dto.avatarUrl,
        passwordHash: dto.password
          ? await argon2.hash(dto.password)
          : undefined,
      },
      include: this.include,
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'profile',
      targetId: id,
      targetLabel: user.email,
    });
    return this.present(user);
  }

  private async resolveRole(roleId?: string, roleName = 'Worker') {
    if (roleId)
      return this.prisma.role.findUniqueOrThrow({ where: { id: roleId } });
    return this.prisma.role.findUniqueOrThrow({ where: { name: roleName } });
  }

  private async present(user: any) {
    const customPermissions = this.permissions.asPermissionMap(
      user.customPermissions,
    );
    const { passwordHash: _passwordHash, ...safe } = user;
    return {
      ...safe,
      status: String(user.status).toLowerCase(),
      roleName: user.role?.name,
      customPermissions,
      effectivePermissions: await this.permissions.resolveEffectivePermissions(
        user.id,
      ),
    };
  }

  private readonly include = {
    role: true,
    permissionOverrides: true,
    activityHistory: { orderBy: { createdAt: 'desc' as const }, take: 20 },
  };
}
