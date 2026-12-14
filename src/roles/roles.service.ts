import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRoleDto, RoleQueryDto, UpdateRoleDto } from './dto/role.dto';

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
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
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
        ...toSkipTake(query),
      }),
      this.prisma.role.count({ where }),
    ]);
    return collectionResponse(data, totalItems, query);
  }

  async create(dto: CreateRoleDto, audit: AuditLogInput) {
    const role = await this.prisma.role.create({
      data: {
        name: dto.name.trim(),
        description: dto.description,
        permissions: (dto.permissions ?? {}) as Prisma.InputJsonValue,
        system: dto.system ?? false,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'roles',
      targetId: role.id,
      targetLabel: role.name,
    });
    return role;
  }

  async update(id: string, dto: UpdateRoleDto, audit: AuditLogInput) {
    const role = await this.prisma.role.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        description: dto.description,
        permissions: dto.permissions as Prisma.InputJsonValue | undefined,
        system: dto.system,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'roles',
      targetId: role.id,
      targetLabel: role.name,
    });
    return role;
  }

  async delete(id: string, audit: AuditLogInput) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    if (!role) throw new NotFoundException('Role not found.');
    if (role.system)
      throw new ConflictException('System roles cannot be deleted.');
    if (role._count.users > 0)
      throw new ConflictException('Role is assigned to users.');
    await this.prisma.role.delete({ where: { id } });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'roles',
      targetId: id,
      targetLabel: role.name,
    });
    return { success: true };
  }
}
