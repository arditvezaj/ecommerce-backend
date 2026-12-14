import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { csvExport, toCsv } from '../common/utils/csv';
import { PrismaService } from '../prisma/prisma.service';
import type { AuditLogInput } from './audit-log.types';
import { AuditLogQueryDto } from './dto/audit-log.dto';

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
    const where: Prisma.AuditLogWhereInput = {
      module: query.module,
      action: query.action,
      OR: containsInsensitive(query.search)
        ? [
            { action: containsInsensitive(query.search) },
            { module: containsInsensitive(query.search) },
            { targetLabel: containsInsensitive(query.search) },
          ]
        : undefined,
    };

    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...toSkipTake(query),
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return collectionResponse(data, totalItems, query);
  }

  async export(query: PaginationQueryDto) {
    const rows = await this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 5000,
      where: containsInsensitive(query.search)
        ? {
            OR: [
              { action: containsInsensitive(query.search) },
              { module: containsInsensitive(query.search) },
              { targetLabel: containsInsensitive(query.search) },
            ],
          }
        : undefined,
    });

    return csvExport(
      `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(rows, [
        { key: 'createdAt', header: 'Created At' },
        { key: 'actorId', header: 'Actor ID' },
        { key: 'module', header: 'Module' },
        { key: 'action', header: 'Action' },
        { key: 'targetId', header: 'Target ID' },
        { key: 'targetLabel', header: 'Target Label' },
        { key: 'requestId', header: 'Request ID' },
      ]),
    );
  }
}
