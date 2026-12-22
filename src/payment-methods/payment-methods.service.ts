import { Injectable, NotFoundException } from '@nestjs/common';
import { PaymentMethod, Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { bulkResult } from '../common/utils/bulk';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { PrismaService } from '../prisma/prisma.service';
import { generateUniqueCode, normalizeCode } from '../taxes/code.util';
import {
  CreatePaymentMethodDto,
  PaymentMethodQueryDto,
  UpdatePaymentMethodDto,
} from './dto/payment-method.dto';
import { err } from '../common/i18n/translate';

const SORT_FIELDS = {
  name: 'name',
  code: 'code',
  provider: 'provider',
  active: 'active',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
};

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
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.paymentMethod.count({ where }),
    ]);
    return collectionResponse(
      data.map((row) => presentPayment(row)),
      totalItems,
      query,
    );
  }

  async get(id: string) {
    const method = await this.prisma.paymentMethod.findUnique({
      where: { id },
    });
    if (!method) throw new NotFoundException(err('paymentMethod.notFound'));
    return presentPayment(method, true);
  }

  async create(dto: CreatePaymentMethodDto, audit: AuditLogInput) {
    const code = dto.code?.trim()
      ? normalizeCode(dto.code)
      : await generateUniqueCode(
          [dto.name],
          async (candidate) =>
            Boolean(
              await this.prisma.paymentMethod.findUnique({
                where: { code: candidate },
              }),
            ),
          'PAYMENT',
        );
    const method = await this.prisma.paymentMethod.create({
      data: {
        name: dto.name.trim(),
        code,
        provider: dto.provider,
        active: dto.active,
        description: dto.description,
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
    return presentPayment(method, true);
  }

  async update(id: string, dto: UpdatePaymentMethodDto, audit: AuditLogInput) {
    const method = await this.prisma.paymentMethod.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        code: dto.code?.trim() ? normalizeCode(dto.code) : undefined,
        provider: dto.provider,
        active: dto.active,
        description: dto.description,
        config: dto.config as Prisma.InputJsonValue | undefined,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'payments',
      targetId: method.id,
      targetLabel: method.code,
    });
    return presentPayment(method, true);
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
    return bulkResult([id], [id]);
  }
}

/** `config` may hold provider credentials, so it is only included on request. */
export const presentPayment = (method: PaymentMethod, withConfig = false) => {
  const { config, ...rest } = method;
  return {
    ...rest,
    provider: method.provider ?? '',
    ...(withConfig ? { config } : {}),
  };
};
