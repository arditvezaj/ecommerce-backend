import { BadRequestException, ConflictException } from '@nestjs/common';
import { BrandsService } from './brands/brands.service';
import { CategoriesService } from './categories/categories.service';
import { DashboardService } from './dashboard/dashboard.service';
import { DealsService } from './deals/deals.service';
import { NotificationsService } from './notifications/notifications.service';
import { PaymentMethodsService } from './payment-methods/payment-methods.service';
import { PermissionsService } from './permissions/permissions.service';
import { ReviewsService } from './reviews/reviews.service';
import { RolesService } from './roles/roles.service';
import { SettingsService } from './settings/settings.service';
import { ShippingMethodsService } from './shipping-methods/shipping-methods.service';
import { TaxesService } from './taxes/taxes.service';

describe('feature use cases', () => {
  it('prevents deleting a referenced category unless force is explicit', async () => {
    const prisma = {
      category: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'category-1', name: 'Shoes' }),
      },
      product: {
        count: jest.fn().mockResolvedValue(2),
      },
    };
    const service = new CategoriesService(prisma as any, {} as any);

    await expect(
      service.delete('category-1', false, {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('force-deletes referenced brands by detaching products first', async () => {
    const tx = {
      product: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
      brand: { delete: jest.fn().mockResolvedValue({}) },
    };
    const audit = { write: jest.fn().mockResolvedValue({}) };
    const prisma = {
      brand: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'brand-1', name: 'Acme' }),
      },
      product: {
        count: jest.fn().mockResolvedValue(2),
      },
      $transaction: jest.fn((callback: any) => callback(tx)),
    };
    const service = new BrandsService(prisma as any, audit as any);

    await expect(service.delete('brand-1', true, {})).resolves.toEqual({
      success: true,
      count: 1,
      affectedIds: ['brand-1'],
      skippedIds: [],
    });
    expect(tx.product.updateMany).toHaveBeenCalledWith({
      where: { brandId: 'brand-1' },
      data: { brandId: null },
    });
    expect(tx.brand.delete).toHaveBeenCalledWith({ where: { id: 'brand-1' } });
  });

  it('normalizes deal codes and rejects percentage deals above 100%', async () => {
    const prisma = {
      coupon: {
        create: jest.fn().mockResolvedValue({
          id: 'deal-1',
          code: 'SUMMER10',
          name: 'Summer',
          type: 'PERCENTAGE',
          value: 10,
        }),
      },
    };
    const service = new DealsService(
      prisma as any,
      { write: jest.fn() } as any,
    );

    await expect(
      service.create(
        { code: ' summer10 ', name: 'Summer', type: 'percentage', value: 10 },
        {},
      ),
    ).resolves.toMatchObject({
      code: 'SUMMER10',
      type: 'percentage',
      value: 10,
    });

    expect(prisma.coupon.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ code: 'SUMMER10', type: 'PERCENTAGE' }),
    });
    await expect(
      service.create(
        { code: 'bad', name: 'Bad', type: 'percentage', value: 101 },
        {},
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('approves reviews with moderation metadata and audit entry', async () => {
    const prisma = {
      review: {
        update: jest.fn().mockResolvedValue({
          id: 'review-1',
          title: 'Nice',
          customerName: 'Sam',
          status: 'APPROVED',
          product: { name: 'Hoodie' },
        }),
      },
    };
    const audit = { write: jest.fn().mockResolvedValue({}) };
    const service = new ReviewsService(prisma as any, audit as any);

    await expect(
      service.status('review-1', { status: 'approved' }, 'admin-1', {}),
    ).resolves.toMatchObject({ status: 'approved', productName: 'Hoodie' });

    expect(prisma.review.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'review-1' },
        data: expect.objectContaining({
          status: 'APPROVED',
          moderatedById: 'admin-1',
          moderatedAt: expect.any(Date),
        }),
      }),
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'approve', module: 'reviews' }),
    );
  });

  it('marks notifications read individually and in bulk', async () => {
    const prisma = {
      notification: {
        update: jest.fn().mockResolvedValue({
          id: 'notification-1',
          title: 'Stock',
          status: 'READ',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'notification-1', customerId: null }),
        // Only notification-1 is an admin notification; notification-2 is skipped.
        findMany: jest.fn().mockResolvedValue([{ id: 'notification-1' }]),
      },
    };
    const audit = { write: jest.fn().mockResolvedValue({}) };
    const service = new NotificationsService(prisma as any, audit as any);

    await expect(service.read('notification-1', {})).resolves.toMatchObject({
      status: 'read',
      read: true,
    });
    await expect(
      service.bulkRead(['notification-1', 'notification-2'], {}),
    ).resolves.toEqual({
      success: true,
      count: 1,
      affectedIds: ['notification-1'],
      skippedIds: ['notification-2'],
    });
    expect(prisma.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ customerId: null }),
      }),
    );

    await service.read('notification-1', {}, false);
    expect(prisma.notification.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: { status: 'UNREAD', readAt: null },
      }),
    );
    await service.read('notification-1', {});
    expect(prisma.notification.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'READ',
          readAt: expect.any(Date),
        }),
      }),
    );
  });

  it('prevents deletion of system roles', async () => {
    const service = new RolesService(
      {
        role: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'role-1',
            name: 'Administrator',
            system: true,
            _count: { users: 0 },
          }),
        },
      } as any,
      {} as any,
      new PermissionsService({} as any),
    );

    await expect(service.delete('role-1', {})).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('validates settings defaultWarehouseId before saving', async () => {
    const service = new SettingsService(
      {
        warehouse: { findUnique: jest.fn().mockResolvedValue(null) },
      } as any,
      {} as any,
    );

    await expect(
      service.update({ defaultWarehouseId: 'warehouse-404' }, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('normalizes tax, shipping, and payment method codes on create', async () => {
    const audit = { write: jest.fn().mockResolvedValue({}) };
    const taxes = new TaxesService(
      {
        taxRule: {
          create: jest.fn().mockResolvedValue({
            id: 'tax-1',
            code: 'VAT20',
            name: 'VAT',
            rate: 20,
          }),
        },
      } as any,
      audit as any,
    );
    const shipping = new ShippingMethodsService(
      {
        shippingMethod: {
          create: jest.fn().mockResolvedValue({
            id: 'ship-1',
            code: 'STANDARD',
            name: 'Standard',
            baseRate: 5,
          }),
        },
      } as any,
      audit as any,
    );
    const payments = new PaymentMethodsService(
      {
        paymentMethod: {
          create: jest.fn().mockResolvedValue({
            id: 'pay-1',
            code: 'CARD',
            name: 'Card',
          }),
        },
      } as any,
      audit as any,
    );

    await expect(
      taxes.create({ code: ' vat20 ', name: 'VAT', rate: 20 }, {}),
    ).resolves.toMatchObject({ code: 'VAT20', rate: 20 });
    await expect(
      shipping.create(
        { code: ' standard ', name: 'Standard', baseRate: 5 },
        {},
      ),
    ).resolves.toMatchObject({ code: 'STANDARD', baseRate: 5 });
    await expect(
      payments.create({ code: ' card ', name: 'Card' }, {}),
    ).resolves.toMatchObject({ code: 'CARD' });
  });

  it('returns dashboard metrics in the admin dashboard shape', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-30T10:00:00.000Z'));
    const order = {
      id: 'order-1',
      number: 'ORD-1',
      status: 'PROCESSING',
      grandTotal: 99.5,
      createdAt: new Date('2026-06-29T12:00:00.000Z'),
      customer: { name: 'Customer One' },
    };
    const count = jest.fn();
    const prisma = {
      order: {
        count: count
          .mockResolvedValueOnce(10) // orders in range
          .mockResolvedValueOnce(4), // pending orders
        aggregate: jest
          .fn()
          .mockResolvedValue({ _sum: { grandTotal: 1234.5 } }),
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            {
              createdAt: new Date('2026-06-29T12:00:00.000Z'),
              grandTotal: 99.5,
              paymentStatus: 'PAID',
              status: 'PROCESSING',
            },
            {
              createdAt: new Date('2026-06-30T08:00:00.000Z'),
              grandTotal: 20,
              paymentStatus: 'PENDING',
              status: 'PENDING',
            },
          ])
          .mockResolvedValueOnce([order]),
      },
      product: {
        count: jest.fn().mockResolvedValueOnce(25).mockResolvedValueOnce(2),
        fields: { lowStockThreshold: 'lowStockThreshold' },
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'product-1', name: 'Hoodie' }]),
      },
      user: { count: jest.fn().mockResolvedValue(3) },
      customer: { count: jest.fn().mockResolvedValue(7) },
      review: { count: jest.fn().mockResolvedValue(1) },
      orderItem: {
        groupBy: jest.fn().mockResolvedValue([
          {
            productId: 'product-1',
            _sum: { quantity: 5, totalPrice: 295 },
          },
        ]),
      },
    };
    const audit = { latest: jest.fn().mockResolvedValue([]) };
    const service = new DashboardService(prisma as any, audit as any);

    const metrics = await service.metrics('7d', {
      permissions: { orders: { view: true, update: true } },
    } as any);
    jest.useRealTimers();

    expect(metrics).toMatchObject({
      range: '7d',
      totalRevenue: 1234.5,
      totalOrders: 10,
      totalCustomers: 7,
      lowStockProducts: 2,
      pendingOrders: 4,
      bestSellingProducts: [
        { productId: 'product-1', name: 'Hoodie', units: 5, revenue: 295 },
      ],
      recentActivity: [],
      totals: { orders: 10, products: 25, users: 3, lowStock: 2 },
      recentOrders: [
        { id: 'order-1', orderNumber: 'ORD-1', status: 'processing' },
      ],
    });
    expect(metrics.salesByDay).toHaveLength(7);
    expect(metrics.salesByDay[0].label).toBe('2026-06-24');
    expect(metrics.salesByDay.slice(-2)).toEqual([
      { label: '2026-06-29', revenue: 99.5, orders: 1 },
      { label: '2026-06-30', revenue: 0, orders: 1 },
    ]);
    expect(metrics.roleWidgets.map((widget) => widget.title)).toEqual([
      'Orders to process',
      'Revenue',
    ]);
  });
});
