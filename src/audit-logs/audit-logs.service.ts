import { Injectable } from '@nestjs/common';
import { AuditLog, Prisma } from '@prisma/client';
import { csvExport, toCsv } from '../common/utils/csv';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { PrismaService } from '../prisma/prisma.service';
import type { AuditLogInput } from './audit-log.types';
import { AuditLogQueryDto } from './dto/audit-log.dto';

const SORT_FIELDS = {
  actor: 'actorId',
  action: 'action',
  module: 'module',
  target: 'targetLabel',
  createdAt: 'createdAt',
};

@Injectable()
export class AuditLogsService {
  constructor(private readonly prisma: PrismaService) {}

  write(input: AuditLogInput, client: Prisma.TransactionClient = this.prisma) {
    return client.auditLog.create({
      data: {
        actorId: input.actorId,
        action: input.action ?? 'unknown',
        module: input.module ?? 'unknown',
        targetId: input.targetId,
        targetLabel: input.targetLabel,
        metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
        ip: input.ip,
        requestId: input.requestId,
      },
    });
  }

  async list(query: AuditLogQueryDto) {
    const where = this.where(query);
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return collectionResponse(await this.presentMany(data), totalItems, query);
  }

  async latest(take: number) {
    const rows = await this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take,
    });
    return this.presentMany(rows);
  }

  async export(query: AuditLogQueryDto, audit?: AuditLogInput) {
    const rows = await this.prisma.auditLog.findMany({
      where: this.where(query),
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    if (audit) {
      await this.write({ ...audit, action: 'export', module: 'auditLogs' });
    }

    return csvExport(
      `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(await this.presentMany(rows), [
        { key: 'createdAt', header: 'Created At' },
        { key: 'actor', header: 'Actor' },
        { key: 'actorId', header: 'Actor ID' },
        { key: 'module', header: 'Module' },
        { key: 'action', header: 'Action' },
        { key: 'target', header: 'Target' },
        { key: 'targetId', header: 'Target ID' },
        { key: 'requestId', header: 'Request ID' },
      ]),
    );
  }

  /**
   * Adds the display fields the dashboard uses (`actor`, `target`),
   * resolving actor ids to user names in a single query.
   */
  async presentMany(rows: AuditLog[]) {
    const actorIds = [
      ...new Set(rows.map((row) => row.actorId).filter(Boolean)),
    ] as string[];
    const users = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const names = new Map(
      users.map((user) => [user.id, user.name || user.email]),
    );

    return rows.map((row) => ({
      ...row,
      actor: row.actorId
        ? (names.get(row.actorId) ?? 'Unknown user')
        : 'System',
      target: row.targetLabel ?? row.targetId ?? '',
    }));
  }

  private where(query: AuditLogQueryDto): Prisma.AuditLogWhereInput {
    const search = containsInsensitive(query.search);
    return {
      module: query.module || undefined,
      action: query.action || undefined,
      OR: search
        ? [
            { action: search },
            { module: search },
            { targetLabel: search },
            { targetId: search },
          ]
        : undefined,
    };
  }
}
