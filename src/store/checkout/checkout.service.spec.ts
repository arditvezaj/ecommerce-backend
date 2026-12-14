import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { applyStockDelta } from '../../inventory/stock-ledger';
import { CheckoutService, generateOrderNumber } from './checkout.service';

jest.mock('../../inventory/stock-ledger', () => ({
  applyStockDelta: jest.fn(),
}));

const customer = { id: 'cust-1', email: 'c@example.test', name: 'Cee' };
const dto = {
  shippingAddress: {
    name: 'Cee',
    line1: '1 Main',
    city: 'Town',
    country: 'HU',
  },
  shippingMethodId: 'ship-1',
  paymentMethodId: 'pay-1',
};

const quote = (overrides: Record<string, any> = {}) => ({
  items: [
    {
      id: 'line-1',
      productId: 'p1',
      variantId: null,
      name: 'Hoodie',
      variantName: null,
      sku: 'H1',
      quantity: 2,
      unitPrice: 50,
      lineTotal: 100,
      taxRate: 20,
      available: true,
      unavailableReason: null,
    },
  ],
  summary: {
    itemCount: 2,
    subtotal: 100,
    discountTotal: 0,
    taxTotal: 20,
    shippingTotal: 5,
    total: 125,
    currency: 'USD',
    coupon: null,
    shippingMethod: { id: 'ship-1', name: 'Standard', price: 5 },
  },
  ...overrides,
});

const setup = (quoteValue: any = quote()) => {
  const tx = {
    customerAddress: { findFirst: jest.fn() },
    paymentMethod: { findFirst: jest.fn().mockResolvedValue({ id: 'pay-1' }) },
    coupon: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    order: {
      create: jest.fn().mockImplementation(({ data }) =>
        Promise.resolve({
          id: 'order-1',
          ...data,
          fulfillmentStatus: 'UNFULFILLED',
          items: [],
          timeline: [],
        }),
      ),
    },
    cartItem: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  const prisma = {
    $transaction: jest.fn((callback: any) => callback(tx)),
  };
  const pricing = { quote: jest.fn().mockResolvedValue(quoteValue) };
  const audit = { write: jest.fn().mockResolvedValue({}) };
  const notifier = { notify: jest.fn().mockResolvedValue({}) };
  const store = {
    methodNames: jest
      .fn()
      .mockResolvedValue({ shipping: new Map(), payment: new Map() }),
  };
  const service = new CheckoutService(
    prisma as any,
    pricing as any,
    audit as any,
    notifier as any,
    store as any,
  );
  return { service, tx, prisma, pricing, audit, notifier };
};

describe('CheckoutService', () => {
  beforeEach(() =>
    jest.mocked(applyStockDelta).mockReset().mockResolvedValue(null),
  );

  it('places an order, reserves stock, clears the cart and notifies', async () => {
    const { service, tx, pricing, notifier, audit } = setup();
    const order = await service.checkout(customer, dto);

    expect(pricing.quote).toHaveBeenCalledWith(
      'cust-1',
      { couponCode: undefined, shippingMethodId: 'ship-1' },
      tx,
    );
    expect(applyStockDelta).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        productId: 'p1',
        delta: -2,
        type: 'SALE',
        preventNegative: true,
      }),
    );
    expect(tx.order.create.mock.calls[0][0].data).toMatchObject({
      customerId: 'cust-1',
      status: 'PENDING',
      paymentStatus: 'PENDING',
      grandTotal: 125,
      shippingMethodId: 'ship-1',
      paymentMethodId: 'pay-1',
    });
    expect(tx.cartItem.deleteMany).toHaveBeenCalledWith({
      where: { customerId: 'cust-1' },
    });
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({ module: 'orders', action: 'create' }),
    );
    expect(notifier.notify).toHaveBeenCalledWith(
      'cust-1',
      expect.objectContaining({ title: 'Order received' }),
    );
    expect(order).toMatchObject({
      status: 'pending',
      total: 125,
      canCancel: true,
    });
    expect(order).not.toHaveProperty('internalNotes');
  });

  it('rejects an empty cart without touching stock', async () => {
    const { service, tx } = setup(quote({ items: [] }));
    await expect(service.checkout(customer, dto as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(applyStockDelta).not.toHaveBeenCalled();
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it('fails when stock runs out and creates no order', async () => {
    jest
      .mocked(applyStockDelta)
      .mockRejectedValue(
        new BadRequestException('Insufficient stock for Hoodie.'),
      );
    const { service, tx } = setup();
    await expect(service.checkout(customer, dto as any)).rejects.toThrow(
      'Insufficient stock',
    );
    expect(tx.order.create).not.toHaveBeenCalled();
    expect(tx.cartItem.deleteMany).not.toHaveBeenCalled();
  });

  it('requires an address', async () => {
    const { service } = setup();
    await expect(
      service.checkout(customer, { ...dto, shippingAddress: undefined } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an exhausted coupon claimed concurrently', async () => {
    const withCoupon = quote();
    withCoupon.summary.coupon = {
      id: 'c1',
      code: 'SAVE',
      type: 'PERCENTAGE',
      value: 10,
      usageLimit: 1,
    } as any;
    const { service, tx } = setup(withCoupon);
    tx.coupon.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.checkout(customer, { ...dto, couponCode: 'SAVE' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it('retries serialization conflicts', async () => {
    const { service, prisma, tx } = setup();
    const conflict = new Prisma.PrismaClientKnownRequestError('conflict', {
      code: 'P2034',
      clientVersion: 'test',
    });
    prisma.$transaction
      .mockRejectedValueOnce(conflict)
      .mockImplementation((callback: any) => callback(tx));
    await expect(service.checkout(customer, dto as any)).resolves.toMatchObject(
      { status: 'pending' },
    );
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('generates order numbers in the expected format', () => {
    expect(generateOrderNumber(new Date('2026-12-14T10:00:00Z'))).toMatch(
      /^ORD-20261214-[0-9A-Z]{6}$/,
    );
  });
});
