import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { err } from '../common/i18n/translate';
import { bulkResult } from '../common/utils/bulk';
import { countryCode } from '../common/utils/country';
import { toNumber } from '../common/utils/number';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateShippingZoneDto,
  ShippingRateDto,
  UpdateShippingZoneDto,
} from './shipping-zone.dto';

const INCLUDE = {
  rates: {
    orderBy: [{ minWeightGrams: 'asc' as const }, { price: 'asc' as const }],
    include: { shippingMethod: { select: { id: true, name: true } } },
  },
};
type Zone = Prisma.ShippingZoneGetPayload<{ include: typeof INCLUDE }>;

const present = (zone: Zone) => ({
  ...zone,
  rates: zone.rates.map(({ shippingMethod, ...rate }) => ({
    ...rate,
    price: toNumber(rate.price),
    shippingMethodName: shippingMethod.name,
  })),
});

/**
 * Delivery prices by country, city and weight. A method without any rates
 * keeps its flat price everywhere; once it has rates, it delivers only to
 * the zones that have one.
 */
@Injectable()
export class ShippingZonesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list() {
    const zones = await this.prisma.shippingZone.findMany({
      include: INCLUDE,
      orderBy: { name: 'asc' },
    });
    return zones.map(present);
  }

  async get(id: string) {
    const zone = await this.prisma.shippingZone.findUnique({
      where: { id },
      include: INCLUDE,
    });
    if (!zone) throw new NotFoundException(err('shippingZone.notFound'));
    return present(zone);
  }

  async create(dto: CreateShippingZoneDto, audit: AuditLogInput) {
    await this.checkRates(dto.rates);
    const zone = await this.prisma.shippingZone.create({
      data: {
        name: dto.name.trim(),
        countries: dto.countries.map(countryCode),
        cities: dto.cities?.map((city) => city.trim()).filter(Boolean),
        active: dto.active,
        rates: dto.rates && { create: dto.rates.map(rateData) },
      },
      include: INCLUDE,
    });
    await this.log(audit, 'create', zone);
    return present(zone);
  }

  async update(id: string, dto: UpdateShippingZoneDto, audit: AuditLogInput) {
    await this.get(id);
    await this.checkRates(dto.rates);
    const zone = await this.prisma.shippingZone.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        countries: dto.countries?.map(countryCode),
        cities: dto.cities?.map((city) => city.trim()).filter(Boolean),
        active: dto.active,
        rates: dto.rates && {
          deleteMany: {},
          create: dto.rates.map(rateData),
        },
      },
      include: INCLUDE,
    });
    await this.log(audit, 'update', zone);
    return present(zone);
  }

  async delete(id: string, audit: AuditLogInput) {
    await this.get(id);
    const zone = await this.prisma.shippingZone.delete({ where: { id } });
    await this.log(audit, 'delete', zone);
    return bulkResult([id], [id]);
  }

  private async checkRates(rates: ShippingRateDto[] | undefined) {
    if (!rates?.length) return;
    if (
      rates.some(
        (rate) =>
          rate.maxWeightGrams &&
          rate.maxWeightGrams <= (rate.minWeightGrams ?? 0),
      )
    )
      throw new BadRequestException(err('errors.badRequest'));
    const ids = [...new Set(rates.map((rate) => rate.shippingMethodId))];
    const known = await this.prisma.shippingMethod.count({
      where: { id: { in: ids } },
    });
    if (known !== ids.length)
      throw new BadRequestException(err('shippingMethod.notFound'));
  }

  private log(
    audit: AuditLogInput,
    action: string,
    zone: { id: string; name: string },
  ) {
    return this.audit.write({
      ...audit,
      action,
      module: 'shipping',
      targetId: zone.id,
      targetLabel: zone.name,
      metadata: { entity: 'zone' },
    });
  }
}

const rateData = (rate: ShippingRateDto) => ({
  shippingMethodId: rate.shippingMethodId,
  price: rate.price,
  minWeightGrams: rate.minWeightGrams ?? 0,
  maxWeightGrams: rate.maxWeightGrams ?? null,
  estimatedDays: rate.estimatedDays?.trim() || null,
});
