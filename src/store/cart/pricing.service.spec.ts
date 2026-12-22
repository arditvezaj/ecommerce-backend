import { PricingService } from './pricing.service';

const line = (overrides: Record<string, any> = {}) => ({
  id: 'line-1',
  quantity: 2,
  variant: null,
  ...overrides,
  product: {
    id: 'p1',
    name: 'Hoodie',
    sku: 'H1',
    status: 'ACTIVE',
    trackInventory: true,
    stock: 10,
    basePrice: 50,
    discountPrice: null,
    taxRate: 20,
    images: [],
    _count: { variants: 0 },
    ...overrides.product,
  },
});

const coupon = (overrides: Record<string, any> = {}) => ({
  id: 'c1',
  code: 'SAVE',
  type: 'PERCENTAGE',
  value: 10,
  active: true,
  startsAt: null,
  endsAt: null,
  usageLimit: null,
  usageCount: 0,
  minimumOrderValue: null,
  ...overrides,
});

const setup = (rows: any[], options: { coupon?: any; shipping?: any } = {}) => {
  const client = {
    cartItem: { findMany: jest.fn().mockResolvedValue(rows) },
    appSettings: {
      findUnique: jest.fn().mockResolvedValue({ currency: 'EUR' }),
    },
    coupon: { findUnique: jest.fn().mockResolvedValue(options.coupon ?? null) },
    shippingMethod: {
      findFirst: jest.fn().mockResolvedValue(options.shipping ?? null),
    },
  };
  return new PricingService(client as any);
};

describe('PricingService', () => {
  it('does not sell products an admin marked unavailable', async () => {
    const { items, summary } = await setup([
      line({ product: { availability: 'UNAVAILABLE' } }),
    ]).quote('cust');
    expect(items[0].available).toBe(false);
    expect(summary.total).toBe(0);
  });

  it('prices lines with tax and no coupon', async () => {
    const { summary, items } = await setup([line()]).quote('cust');
    expect(items[0]).toMatchObject({
      unitPrice: 50,
      lineTotal: 100,
      available: true,
    });
    expect(summary).toMatchObject({
      itemCount: 2,
      subtotal: 100,
      discountTotal: 0,
      taxTotal: 20,
      total: 120,
      currency: 'EUR',
      coupon: null,
    });
  });

  it('uses discount and variant prices', async () => {
    const service = setup([
      line({ product: { discountPrice: 40 } }),
      line({
        id: 'line-2',
        quantity: 1,
        variant: { id: 'v1', name: 'XL', sku: 'H1-XL', price: 55, stock: 3 },
        product: { _count: { variants: 1 } },
      }),
    ]);
    const { items } = await service.quote('cust');
    expect(items.map((item) => item.unitPrice)).toEqual([40, 55]);
    expect(items[1].sku).toBe('H1-XL');
  });

  it('applies percentage coupons and scales tax by the discount', async () => {
    const { summary } = await setup([line()], { coupon: coupon() }).quote(
      'cust',
      {
        couponCode: ' save ',
      },
    );
    expect(summary.discountTotal).toBe(10);
    expect(summary.taxTotal).toBe(18);
    expect(summary.total).toBe(108);
    expect(summary.coupon?.code).toBe('SAVE');
  });

  it('caps fixed-amount coupons at the subtotal', async () => {
    const { summary } = await setup([line()], {
      coupon: coupon({ type: 'FIXED_AMOUNT', value: 150 }),
    }).quote('cust', { couponCode: 'SAVE' });
    expect(summary.discountTotal).toBe(100);
    expect(summary.taxTotal).toBe(0);
    expect(summary.total).toBe(0);
  });

  it('makes shipping free with a free-shipping coupon', async () => {
    const { summary } = await setup([line()], {
      coupon: coupon({ type: 'FREE_SHIPPING', value: 0 }),
      shipping: { id: 's1', name: 'Standard', baseRate: 5, rules: {} },
    }).quote('cust', { couponCode: 'SAVE', shippingMethodId: 's1' });
    expect(summary.shippingTotal).toBe(0);
    expect(summary.shippingMethod).toMatchObject({ id: 's1', price: 5 });
  });

  it('rejects coupons below the minimum order value', async () => {
    const { summary } = await setup([line()], {
      coupon: coupon({ minimumOrderValue: 200 }),
    }).quote('cust', { couponCode: 'SAVE' });
    expect(summary.couponError).toMatch(/minimum order/);
    expect(summary.discountTotal).toBe(0);
    expect(summary.coupon).toBeNull();
  });

  it('rejects expired and exhausted coupons', async () => {
    const expired = await setup([line()], {
      coupon: coupon({ endsAt: new Date(Date.now() - 1000) }),
    }).quote('cust', { couponCode: 'SAVE' });
    expect(expired.summary.couponError).toMatch(/expired/);

    const exhausted = await setup([line()], {
      coupon: coupon({ usageLimit: 5, usageCount: 5 }),
    }).quote('cust', { couponCode: 'SAVE' });
    expect(exhausted.summary.couponError).toMatch(/usage limit/);
  });

  it('applies a shipping method free-shipping threshold', async () => {
    const shipping = {
      id: 's1',
      name: 'Standard',
      baseRate: 5,
      rules: { freeShippingThreshold: 80 },
    };
    const above = await setup([line()], { shipping }).quote('cust', {
      shippingMethodId: 's1',
    });
    expect(above.summary.shippingTotal).toBe(0);

    const below = await setup([line({ quantity: 1 })], { shipping }).quote(
      'cust',
      {
        shippingMethodId: 's1',
      },
    );
    expect(below.summary.shippingTotal).toBe(5);
    expect(below.summary.total).toBe(65);
  });

  it('reports an inactive shipping method', async () => {
    const { summary } = await setup([line()]).quote('cust', {
      shippingMethodId: 'missing',
    });
    expect(summary.shippingError).toBeDefined();
    expect(summary.shippingTotal).toBe(0);
  });

  it('excludes unavailable lines from totals', async () => {
    const { items, summary } = await setup([
      line({ quantity: 20 }),
      line({
        id: 'line-2',
        quantity: 1,
        product: { id: 'p2', status: 'ARCHIVED' },
      }),
      line({
        id: 'line-3',
        quantity: 1,
        product: { id: 'p3', _count: { variants: 2 } },
      }),
    ]).quote('cust');
    expect(items.map((item) => item.available)).toEqual([false, false, false]);
    expect(items[0].unavailableReason).toBe('Only 10 left in stock.');
    expect(summary.subtotal).toBe(0);
  });

  describe('quoteItems (guest carts)', () => {
    const product = (overrides: Record<string, any> = {}) => ({
      ...line().product,
      variants: [],
      ...overrides,
    });
    const guestSetup = (products: any[], options: { coupon?: any } = {}) => {
      const client = {
        product: { findMany: jest.fn().mockResolvedValue(products) },
        appSettings: {
          findUnique: jest.fn().mockResolvedValue({ currency: 'EUR' }),
        },
        coupon: {
          findUnique: jest.fn().mockResolvedValue(options.coupon ?? null),
        },
        shippingMethod: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      return { client, service: new PricingService(client as any) };
    };

    it('prices device lines exactly like a server cart', async () => {
      const { service } = guestSetup([product()]);
      const cart = await setup([line()]).quote('cust');
      const guest = await service.quoteItems([
        { productId: 'p1', quantity: 2 },
      ]);
      expect(guest.summary).toEqual(cart.summary);
      expect(guest.items[0]).toMatchObject({
        id: 'p1:',
        unitPrice: 50,
        lineTotal: 100,
        available: true,
      });
    });

    it('merges repeated lines and caps the quantity', async () => {
      const { service } = guestSetup([product({ trackInventory: false })]);
      const { items } = await service.quoteItems([
        { productId: 'p1', quantity: 60 },
        { productId: 'p1', quantity: 60 },
      ]);
      expect(items).toHaveLength(1);
      expect(items[0].quantity).toBe(99);
    });

    it('applies coupons the same way', async () => {
      const { service } = guestSetup([product()], { coupon: coupon() });
      const { summary } = await service.quoteItems(
        [{ productId: 'p1', quantity: 2 }],
        { couponCode: 'save' },
      );
      expect(summary.discountTotal).toBe(10);
    });

    it('reports unknown products and foreign options as unavailable lines', async () => {
      const { service } = guestSetup([
        product({ _count: { variants: 1 }, variants: [] }),
      ]);
      const { items, summary } = await service.quoteItems([
        { productId: 'p1', variantId: 'v-of-other-product', quantity: 1 },
        { productId: 'gone', quantity: 1 },
      ]);
      expect(items.map((item) => item.available)).toEqual([false, false]);
      expect(items[0].unavailableReason).toBe(
        'The selected option does not belong to this product.',
      );
      expect(items[1].unavailableReason).toBe('Product not found.');
      expect(summary.total).toBe(0);
    });
  });
});
