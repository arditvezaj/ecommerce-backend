import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { applyStockDelta } from '../../inventory/stock-ledger';
import { sha256 } from '../auth/customer-auth-codes.service';
import { CheckoutService, generateOrderNumber } from './checkout.service';

jest.mock('../../inventory/stock-ledger', () => ({
  applyStockDelta: jest.fn(),
}));

const customer = { id: 'cust-1', email: 'c@ag-market.com', name: 'Cee' };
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
    amountDue: 125,
    currency: 'USD',
    coupon: null,
    giftCard: null,
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    shippingMethod: { id: 'ship-1', name: 'Standard', price: 5 },
  },
  ...overrides,
});

const setup = (quoteValue: any = quote()) => {
  const tx = {
    customerAddress: { findFirst: jest.fn() },
    paymentMethod: { findFirst: jest.fn().mockResolvedValue({ id: 'pay-1' }) },
    coupon: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    couponRedemption: { create: jest.fn().mockResolvedValue({}) },
    appSettings: { findUnique: jest.fn().mockResolvedValue(null) },
    giftCard: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    giftCardTransaction: { create: jest.fn().mockResolvedValue({}) },
    loyaltyTransaction: {
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    customer: { update: jest.fn().mockResolvedValue({}) },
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
  const pricing = {
    quote: jest.fn().mockResolvedValue(quoteValue),
    quoteItems: jest.fn().mockResolvedValue(quoteValue),
  };
  const audit = { write: jest.fn().mockResolvedValue({}) };
  const notifier = { notify: jest.fn().mockResolvedValue({}) };
  const store = {
    methodNames: jest
      .fn()
      .mockResolvedValue({ shipping: new Map(), payment: new Map() }),
  };
  const invoices = {
    issue: jest.fn().mockResolvedValue({
      number: 'INV-000042',
      issuedAt: new Date('2026-12-15T10:00:00Z'),
    }),
  };
  const emails = {
    enqueueOrderConfirmation: jest.fn().mockResolvedValue(undefined),
    kick: jest.fn(),
  };
  const payments = {
    onlineEnabled: true,
    paymentDueAt: jest.fn().mockReturnValue(new Date('2026-12-21T10:30:00Z')),
    startPayment: jest.fn().mockResolvedValue({
      provider: 'stripe',
      paymentIntentId: 'pi_1',
      clientSecret: 'pi_1_secret',
      publishableKey: 'pk_test_1',
    }),
  };
  const env: Record<string, string> = {};
  const config = { get: (key: string) => env[key] };
  const service = new CheckoutService(
    prisma as any,
    pricing as any,
    audit as any,
    notifier as any,
    store as any,
    invoices as any,
    emails as any,
    undefined,
    payments as any,
    config as any,
  );
  return {
    service,
    tx,
    prisma,
    pricing,
    audit,
    notifier,
    invoices,
    emails,
    payments,
    env,
  };
};

describe('CheckoutService', () => {
  beforeEach(() =>
    jest.mocked(applyStockDelta).mockReset().mockResolvedValue(null),
  );

  it('still returns the order when the audit log or notification fails', async () => {
    const { service, audit, notifier, emails } = setup();
    audit.write.mockRejectedValue(new Error('audit down'));
    notifier.notify.mockRejectedValue(new Error('inbox down'));
    await expect(service.checkout(customer, dto)).resolves.toMatchObject({
      id: 'order-1',
    });
    expect(emails.kick).toHaveBeenCalled();
  });

  it('places an order, reserves stock, clears the cart and notifies', async () => {
    const { service, tx, pricing, notifier, audit } = setup();
    const order = await service.checkout(customer, dto);

    expect(pricing.quote).toHaveBeenCalledWith(
      'cust-1',
      {
        couponCode: undefined,
        shippingMethodId: 'ship-1',
        destination: { country: 'HU', city: 'Town' },
        customerId: 'cust-1',
        email: 'c@ag-market.com',
        forOrder: true,
      },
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
      expect.objectContaining({
        text: { key: 'orderReceived', params: { number: expect.any(String) } },
      }),
    );
    expect(order).toMatchObject({
      status: 'pending',
      total: 125,
      canCancel: true,
    });
    expect(order).not.toHaveProperty('internalNotes');
  });

  it('saves the language, queues one confirmation email and returns the invoice', async () => {
    const { service, tx, invoices, emails } = setup();
    const order = await service.checkout(customer, dto, {
      acceptLanguage: 'sr-Latn-RS,sr;q=0.9,en;q=0.8',
    });

    expect(tx.order.create.mock.calls[0][0].data.locale).toBe('sr');
    // Queued inside the checkout transaction, sent in the background.
    expect(emails.enqueueOrderConfirmation).toHaveBeenCalledWith(
      tx,
      'order-1',
      'c@ag-market.com',
    );
    expect(emails.kick).toHaveBeenCalledTimes(1);
    expect(invoices.issue).toHaveBeenCalledWith('order-1');
    expect(order.invoice).toEqual({
      number: 'INV-000042',
      issuedAt: '2026-12-15T10:00:00.000Z',
      url: '/store/orders/order-1/invoice',
    });
  });

  it('stores no language when Accept-Language has none we support', async () => {
    const { service, tx } = setup();
    await service.checkout(customer, dto, { acceptLanguage: 'fr-FR,it;q=0.5' });
    expect(tx.order.create.mock.calls[0][0].data.locale).toBeNull();
  });

  it('still places the order when issuing the invoice fails', async () => {
    const { service, invoices, emails } = setup();
    invoices.issue.mockRejectedValue(new Error('db hiccup'));
    const order = await service.checkout(customer, dto);
    expect(order.invoice).toBeNull();
    expect(emails.kick).toHaveBeenCalled();
  });

  it('does not queue an email when checkout fails', async () => {
    const { service, emails } = setup(quote({ items: [] }));
    await expect(service.checkout(customer, dto as any)).rejects.toThrow();
    expect(emails.enqueueOrderConfirmation).not.toHaveBeenCalled();
    expect(emails.kick).not.toHaveBeenCalled();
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

  describe('online payment', () => {
    it('creates a Stripe order and returns Payment Sheet parameters', async () => {
      const { service, tx, payments } = setup();
      tx.paymentMethod.findFirst.mockResolvedValue({
        id: 'pay-1',
        provider: 'stripe',
      });
      const order = await service.checkout(customer, dto);
      expect(tx.order.create.mock.calls[0][0].data).toMatchObject({
        paymentStatus: 'PENDING',
        paymentProvider: 'stripe',
        paymentDueAt: new Date('2026-12-21T10:30:00Z'),
      });
      expect(payments.startPayment).toHaveBeenCalledWith('order-1');
      expect(order.payment).toMatchObject({
        provider: 'stripe',
        clientSecret: 'pi_1_secret',
      });
    });

    it('keeps the order when Stripe is down, with payment: null', async () => {
      const { service, tx, payments, emails } = setup();
      tx.paymentMethod.findFirst.mockResolvedValue({
        id: 'pay-1',
        provider: 'stripe',
      });
      payments.startPayment.mockRejectedValue(new Error('stripe down'));
      const order = await service.checkout(customer, dto);
      expect(order).toMatchObject({ id: 'order-1', payment: null });
      expect(emails.kick).toHaveBeenCalled();
    });

    it('treats card methods as before while Stripe is not configured', async () => {
      const { service, tx, payments } = setup();
      payments.onlineEnabled = false;
      tx.paymentMethod.findFirst.mockResolvedValue({
        id: 'pay-1',
        provider: 'stripe',
      });
      const order = await service.checkout(customer, dto);
      expect(tx.order.create.mock.calls[0][0].data.paymentProvider).toBeNull();
      expect(payments.startPayment).not.toHaveBeenCalled();
      expect(order.payment).toBeNull();
    });

    it('never sends cash-on-delivery orders to Stripe', async () => {
      const { service, tx, payments } = setup();
      tx.paymentMethod.findFirst.mockResolvedValue({
        id: 'pay-1',
        provider: 'manual',
      });
      const order = await service.checkout(customer, dto);
      expect(tx.order.create.mock.calls[0][0].data.paymentProvider).toBeNull();
      expect(payments.startPayment).not.toHaveBeenCalled();
      expect(order.payment).toBeNull();
    });
  });

  describe('verified email requirement', () => {
    it('is off by default', async () => {
      const { service } = setup();
      await expect(
        service.checkout({ ...customer, emailVerified: false }, dto),
      ).resolves.toMatchObject({ id: 'order-1' });
    });

    it('refuses unverified customers when CHECKOUT_REQUIRES_VERIFIED_EMAIL=true', async () => {
      const { service, env, prisma } = setup();
      env.CHECKOUT_REQUIRES_VERIFIED_EMAIL = 'true';
      await expect(
        service.checkout({ ...customer, emailVerified: false }, dto),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      await expect(
        service.checkout({ ...customer, emailVerified: true }, dto),
      ).resolves.toMatchObject({ id: 'order-1' });
    });
  });

  describe('guest checkout', () => {
    const guestDto = {
      ...dto,
      email: ' Guest@Example.COM ',
      name: 'Guest Buyer',
      phone: '+383 44 123 456',
      items: [{ productId: 'p1', quantity: 2 }],
    };

    it('prices the sent lines with the shared pricing and stores the guest contact', async () => {
      const { service, tx, pricing } = setup();
      const order = await service.checkoutGuest(guestDto);

      expect(pricing.quote).not.toHaveBeenCalled();
      expect(pricing.quoteItems).toHaveBeenCalledWith(
        guestDto.items,
        expect.objectContaining({
          couponCode: undefined,
          shippingMethodId: 'ship-1',
        }),
        tx,
      );
      const data = tx.order.create.mock.calls[0][0].data;
      expect(data).toMatchObject({
        customerId: null,
        guestEmail: 'guest@example.com',
        guestName: 'Guest Buyer',
        guestPhone: '+383 44 123 456',
      });
      // Only the hash is stored; the token goes back once.
      const token = order.accessToken ?? '';
      expect(token.length).toBeGreaterThanOrEqual(43);
      expect(data.guestAccessTokenHash).toBe(sha256(token));
    });

    it('emails the guest, issues the invoice and touches no cart or inbox', async () => {
      const { service, tx, emails, invoices, notifier } = setup();
      const order = await service.checkoutGuest(guestDto, {
        acceptLanguage: 'de-DE',
      });
      expect(emails.enqueueOrderConfirmation).toHaveBeenCalledWith(
        tx,
        'order-1',
        'guest@example.com',
      );
      expect(tx.order.create.mock.calls[0][0].data.locale).toBe('de');
      expect(invoices.issue).toHaveBeenCalledWith('order-1');
      expect(order.invoice).not.toBeNull();
      expect(tx.cartItem.deleteMany).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('starts a Stripe payment for guests too', async () => {
      const { service, tx, payments } = setup();
      tx.paymentMethod.findFirst.mockResolvedValue({
        id: 'pay-1',
        provider: 'stripe',
      });
      const order = await service.checkoutGuest(guestDto);
      expect(payments.startPayment).toHaveBeenCalledWith('order-1');
      expect(order.payment).toMatchObject({ provider: 'stripe' });
    });

    it('rejects unavailable lines with the same issues list', async () => {
      const { service, tx } = setup(
        quote({
          items: [
            {
              ...quote().items[0],
              name: '',
              available: false,
              unavailableReason: 'Product not found.',
            },
          ],
        }),
      );
      await expect(
        service.checkoutGuest(guestDto as any),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          errorKey: 'errors.checkoutFailed',
          issues: ['Product not found.'],
        }),
      });
      expect(tx.order.create).not.toHaveBeenCalled();
    });
  });
});
