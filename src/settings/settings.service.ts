import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateSettingsDto } from './dto/settings.dto';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async overview() {
    const [settings, products, orders, users, warehouses] = await Promise.all([
      this.get(),
      this.prisma.product.count(),
      this.prisma.order.count(),
      this.prisma.user.count(),
      this.prisma.warehouse.count(),
    ]);
    return { settings, counts: { products, orders, users, warehouses } };
  }

  async get() {
    return this.prisma.appSettings.upsert({
      where: { singleton: true },
      update: {},
      create: { singleton: true },
      include: { defaultWarehouse: true },
    });
  }

  async update(dto: UpdateSettingsDto, audit: AuditLogInput) {
    if (dto.defaultWarehouseId) {
      const warehouse = await this.prisma.warehouse.findUnique({
        where: { id: dto.defaultWarehouseId },
      });
      if (!warehouse)
        throw new BadRequestException(
          'defaultWarehouseId must reference an existing warehouse.',
        );
    }

    const settings = await this.prisma.appSettings.upsert({
      where: { singleton: true },
      create: {
        singleton: true,
        storeName: dto.storeName,
        currency: dto.currency,
        timezone: dto.timezone,
        supportEmail: dto.supportEmail,
        defaultWarehouseId: dto.defaultWarehouseId,
        metadata: (dto.metadata ?? {}) as any,
      },
      update: {
        storeName: dto.storeName,
        currency: dto.currency,
        timezone: dto.timezone,
        supportEmail: dto.supportEmail,
        defaultWarehouseId: dto.defaultWarehouseId,
        metadata: dto.metadata as any,
      },
      include: { defaultWarehouse: true },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'settings',
      targetId: settings.id,
      targetLabel: settings.storeName,
    });
    return settings;
  }
}
