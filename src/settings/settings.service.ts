import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { toNullableNumber, toNumber } from '../common/utils/number';
import { NotificationsService } from '../notifications/notifications.service';
import { presentPayment } from '../payment-methods/payment-methods.service';
import { PrismaService } from '../prisma/prisma.service';
import { presentShipping } from '../shipping-methods/shipping-methods.service';
import { presentTax } from '../taxes/taxes.service';
import { UpdateSettingsDto } from './dto/settings.dto';
import { err } from '../common/i18n/translate';

type SettingsRow = Prisma.AppSettingsGetPayload<{
  include: { defaultWarehouse: true };
}>;

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  /** Everything the dashboard settings screen renders, in one request. */
  async overview() {
    const [
      settings,
      products,
      orders,
      users,
      customers,
      warehouses,
      coupons,
      taxRules,
      shippingMethods,
      paymentMethods,
      reviews,
      notifications,
      auditLogs,
    ] = await Promise.all([
      this.get(),
      this.prisma.product.count(),
      this.prisma.order.count(),
      this.prisma.user.count(),
      this.prisma.customer.count(),
      this.prisma.warehouse.count(),
      this.prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prisma.taxRule.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.shippingMethod.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.paymentMethod.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.review.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { product: { select: { name: true } } },
      }),
      this.notifications?.latest(20) ?? Promise.resolve([]),
      this.audit.latest(20),
    ]);

    return {
      settings,
      counts: { products, orders, users, customers, warehouses },
      coupons: coupons.map((coupon) => ({
        ...coupon,
        description: coupon.description ?? '',
        type:
          coupon.type === 'FIXED_AMOUNT'
            ? 'fixed'
            : String(coupon.type).toLowerCase(),
        value: toNumber(coupon.value),
        minimumOrderValue:
          toNullableNumber(coupon.minimumOrderValue) ?? undefined,
        usageLimit: coupon.usageLimit ?? undefined,
      })),
      taxRules: taxRules.map(presentTax),
      shippingMethods: shippingMethods.map(presentShipping),
      paymentMethods: paymentMethods.map((method) => presentPayment(method)),
      reviews: reviews.map((review) => ({
        ...review,
        status: String(review.status).toLowerCase(),
        productId: review.productId ?? '',
        productName: review.product?.name ?? '',
        authorName: review.customerName,
        comment: review.content,
      })),
      notifications,
      auditLogs,
    };
  }

  async get() {
    const settings = await this.prisma.appSettings.upsert({
      where: { singleton: true },
      update: {},
      create: { singleton: true },
      include: { defaultWarehouse: true },
    });
    return this.present(settings);
  }

  async update(dto: UpdateSettingsDto, audit: AuditLogInput) {
    if (dto.defaultWarehouseId) {
      const warehouse = await this.prisma.warehouse.findUnique({
        where: { id: dto.defaultWarehouseId },
      });
      if (!warehouse)
        throw new BadRequestException(err('settings.invalidWarehouse'));
    }

    const data = {
      storeName: dto.storeName?.trim(),
      storeDescription: dto.storeDescription,
      storeLogoUrl: dto.storeLogoUrl === '' ? null : dto.storeLogoUrl,
      storefrontUrl: dto.storefrontUrl === '' ? null : dto.storefrontUrl,
      currency: dto.currency?.toUpperCase(),
      timezone: dto.timezone,
      supportEmail: dto.supportEmail === '' ? null : dto.supportEmail,
      storeAddress: dto.storeAddress === '' ? null : dto.storeAddress?.trim(),
      taxNumber: dto.taxNumber === '' ? null : dto.taxNumber?.trim(),
      defaultLocale: dto.defaultLocale,
      defaultWarehouseId:
        dto.defaultWarehouseId === '' ? null : dto.defaultWarehouseId,
      orderApprovalThreshold: dto.orderApprovalThreshold,
      lowStockDigestEnabled: dto.lowStockDigestEnabled,
      taxMode: dto.taxMode,
      returnWindowDays: dto.returnWindowDays,
      abandonedCartEnabled: dto.abandonedCartEnabled,
      abandonedCartHours: dto.abandonedCartHours,
      loyaltyEnabled: dto.loyaltyEnabled,
      loyaltyPointsPerUnit: dto.loyaltyPointsPerUnit,
      loyaltyPointValue: dto.loyaltyPointValue,
      referralPoints: dto.referralPoints,
      metadata: dto.metadata as Prisma.InputJsonValue | undefined,
    };

    const settings = await this.prisma.appSettings.upsert({
      where: { singleton: true },
      create: { singleton: true, ...data },
      update: data,
      include: { defaultWarehouse: true },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'settings',
      targetId: settings.id,
      targetLabel: settings.storeName,
    });
    return this.present(settings);
  }

  private present(settings: SettingsRow) {
    return {
      ...settings,
      storeDescription: settings.storeDescription ?? '',
      supportEmail: settings.supportEmail ?? '',
      storeLogoUrl: settings.storeLogoUrl ?? undefined,
      storefrontUrl: settings.storefrontUrl ?? undefined,
      defaultCurrency: settings.currency,
      defaultWarehouseId: settings.defaultWarehouseId ?? '',
      orderApprovalThreshold: toNumber(settings.orderApprovalThreshold),
      loyaltyPointValue: toNumber(settings.loyaltyPointValue),
    };
  }
}
