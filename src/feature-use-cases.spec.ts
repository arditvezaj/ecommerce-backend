import { BadRequestException, ConflictException } from '@nestjs/common';
import { BrandsService } from './brands/brands.service';
import { CategoriesService } from './categories/categories.service';
import { DashboardService } from './dashboard/dashboard.service';
import { DealsService } from './deals/deals.service';
import { NotificationsService } from './notifications/notifications.service';
import { PaymentMethodsService } from './payment-methods/payment-methods.service';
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
        updateMany: jest.fn().mockResolvedValue({ count: 3 }),
      },
    };
    const audit = { write: jest.fn().mockResolvedValue({}) };
    const service = new NotificationsService(prisma as any, audit as any);

    await expect(service.read('notification-1', {})).resolves.toMatchObject({
      status: 'read',
    });
    await expect(
      service.bulkRead(['notification-1', 'notification-2'], {}),
    ).resolves.toEqual({ success: true, count: 3 });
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

  it('returns dashboard metric totals and recent orders in frontend shape', async () => {
    const service = new DashboardService({
      $transaction: jest.fn().mockResolvedValue([
        10,
        25,
        3,
        2,
        { _sum: { grandTotal: 1234.5 } },
        [
          {
            id: 'order-1',
            number: 'ORD-1',
            status: 'PROCESSING',
            grandTotal: 99.5,
            createdAt: new Date('2026-06-29T12:00:00.000Z'),
            customer: { name: 'Customer One' },
          },
        ],
      ]),
      order: { count: jest.fn(), aggregate: jest.fn(), findMany: jest.fn() },
      product: { count: jest.fn() },
      user: { count: jest.fn() },
    } as any);

    await expect(service.metrics('30d')).resolves.toEqual({
      range: '30d',
      totals: {
        orders: 10,
        products: 25,
        users: 3,
        lowStock: 2,
        revenue: 1234.5,
      },
      recentOrders: [
        {
          id: 'order-1',
          number: 'ORD-1',
          customerName: 'Customer One',
          status: 'processing',
          grandTotal: 99.5,
          createdAt: new Date('2026-06-29T12:00:00.000Z'),
        },
      ],
    });
  });
});
