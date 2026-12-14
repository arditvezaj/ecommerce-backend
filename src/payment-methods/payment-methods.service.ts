import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreatePaymentMethodDto,
  PaymentMethodQueryDto,
  UpdatePaymentMethodDto,
} from './dto/payment-method.dto';

@Injectable()
export class PaymentMethodsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}
  async list(query: PaymentMethodQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.PaymentMethodWhereInput = {
      active: query.active,
      OR: search
        ? [
            { name: search },
            { code: search },
            { provider: search },
            { description: search },
          ]
        : undefined,
    };
    const [data, totalItems] = await this.prisma.$transaction([
      this.prisma.paymentMethod.findMany({
        where,
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
        ...toSkipTake(query),
      }),
      this.prisma.paymentMethod.count({ where }),
    ]);
    return collectionResponse(data, totalItems, query);
  }
  async create(dto: CreatePaymentMethodDto, audit: AuditLogInput) {
    const method = await this.prisma.paymentMethod.create({
      data: {
        ...dto,
        code: dto.code.trim().toUpperCase(),
        name: dto.name.trim(),
        config: (dto.config ?? {}) as Prisma.InputJsonValue,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'payments',
      targetId: method.id,
      targetLabel: method.code,
    });
    return method;
  }
  async update(id: string, dto: UpdatePaymentMethodDto, audit: AuditLogInput) {
    const method = await this.prisma.paymentMethod.update({
      where: { id },
      data: {
        ...dto,
        config: dto.config as Prisma.InputJsonValue | undefined,
        code: dto.code?.trim().toUpperCase(),
        name: dto.name?.trim(),
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'payments',
      targetId: method.id,
      targetLabel: method.code,
    });
    return method;
  }
  async delete(id: string, audit: AuditLogInput) {
    const method = await this.prisma.paymentMethod.delete({ where: { id } });
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'payments',
      targetId: id,
      targetLabel: method.code,
    });
    return { success: true };
  }
}
