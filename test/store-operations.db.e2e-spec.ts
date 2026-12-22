/**
 * The whole API against a real Postgres: orders from checkout to refund,
 * purchasing, returns, points, gift cards, support, content and reports.
 * Opt-in, because it needs a migrated and seeded throwaway database:
 *
 *   DATABASE_URL=<url> pnpm db:deploy && DATABASE_URL=<url> pnpm db:seed
 *   TEST_DATABASE_URL=<url> pnpm test:e2e test/store-operations.db.e2e-spec.ts
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { generateKeyPairSync, randomUUID } from 'crypto';
import request from 'supertest';
import {
  describeWithDatabase,
  startApp,
  type Body,
  type SentMail,
} from './db-app';

const run = randomUUID().slice(0, 8);

describeWithDatabase('store operations against Postgres (e2e)', () => {
  jest.setTimeout(60_000);
  let app: NestExpressApplication;
  let prisma: any;
  let reminders: any;
  let mails: SentMail[];
  let started: Awaited<ReturnType<typeof startApp>>;

  let admin: string;
  let customer: { id: string; token: string; email: string };
  let friend: { id: string; token: string; email: string };
  let productId: string;
  let otherProductId: string;
  let warehouseId: string;
  let shippingMethodId: string;
  let cashId: string;
  const address = {
    name: 'Test Blerësi',
    phone: '+38344000000',
    line1: 'Rruga 1',
    city: 'Prishtinë',
    postalCode: '10000',
    country: 'XK',
  };

  /** As the administrator, unless another token ('' = nobody) is given. */
  const call = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: unknown,
    token: string = admin,
    status?: number,
  ) => started.call(method, path, body, token, status);
  const stockOf = async (id: string) =>
    (await prisma.product.findUnique({ where: { id } })).stock as number;
  const settings = (data: object) =>
    prisma.appSettings.update({ where: { singleton: true }, data });
  const buy = async (
    quantity: number,
    extra: object = {},
    who = customer,
    status?: number,
  ) => {
    await call('delete', '/store/cart', undefined, who.token);
    await call('post', '/store/cart/items', { productId, quantity }, who.token);
    return call(
      'post',
      '/store/checkout',
      {
        shippingAddress: address,
        shippingMethodId,
        paymentMethodId: cashId,
        ...extra,
      },
      who.token,
      status,
    );
  };
  const register = async (name: string, extra: object = {}) => {
    const email = `${name}-${run}@example.test`;
    const res = await call(
      'post',
      '/store/auth/register',
      { name, email, password: 'password123', ...extra },
      '',
    );
    return {
      id: res.customer.id as string,
      token: res.tokens.accessToken as string,
      email,
    };
  };

  beforeAll(async () => {
    started = await startApp();
    ({ app, prisma, mails } = started);
    reminders = started.get(
      'store/account/customer-reminders.service',
      'CustomerRemindersService',
    );

    await settings({
      orderApprovalThreshold: 100_000,
      loyaltyEnabled: true,
      loyaltyPointsPerUnit: 1,
      loyaltyPointValue: 0.01,
      referralPoints: 50,
      taxMode: 'PRODUCT',
      returnWindowDays: 14,
      abandonedCartEnabled: true,
      abandonedCartHours: 24,
    });
    admin = (
      await call(
        'post',
        '/auth/login',
        { email: 'admin@ag-market.com', password: 'password123' },
        '',
      )
    ).tokens.accessToken;
    const make = async (n: number) =>
      (
        await call('post', '/products', {
          name: `Çantë Zgjedhje ${n} ${run}`,
          sku: `E2E-${n}-${run}`,
          barcode: `${n}-${run}`,
          status: 'active',
          basePrice: 100,
          costPrice: 60,
          taxRate: 18,
          stock: 100,
          weightGrams: 500,
          translations: { en: { name: `Handbag ${n} ${run}` } },
        })
      ).id as string;
    productId = await make(1);
    otherProductId = await make(2);
    warehouseId = (
      await prisma.appSettings.findUnique({ where: { singleton: true } })
    ).defaultWarehouseId;
    shippingMethodId = (
      await prisma.shippingMethod.findFirst({ where: { code: 'EXPRESS' } })
    ).id;
    cashId = (await prisma.paymentMethod.findFirst({ where: { code: 'COD' } }))
      .id;
    customer = await register('buyer', {
      marketingOptIn: true,
      termsVersion: 1,
    });
  });

  afterAll(async () => {
    await started?.close();
  });

  it('takes a cash order through shipping, payment and a partial refund', async () => {
    const before = await stockOf(productId);
    const order = await buy(4);
    expect(await stockOf(productId)).toBe(before - 4);
    const line = (await call('get', `/orders/${order.id}`)).items[0];
    expect(line.costPrice).toBe(60);

    // Two parcels: the order is shipped only once everything is on its way.
    const first = await call('post', `/orders/${order.id}/shipments`, {
      items: [{ orderItemId: line.id, quantity: 1 }],
      carrier: 'Posta',
      trackingNumber: 'RR1',
    });
    expect(first.status).not.toBe('shipped');
    const rest = await call('post', `/orders/${order.id}/shipments`, {});
    expect(rest.status).toBe('shipped');
    expect(rest.shipments).toHaveLength(2);
    await call('post', `/orders/${order.id}/shipments`, {}, admin, 409);
    for (const shipment of rest.shipments) {
      await call('patch', `/orders/${order.id}/shipments/${shipment.id}`, {
        status: 'delivered',
      });
    }
    let current = await call('get', `/orders/${order.id}`);
    expect(current.status).toBe('delivered');

    if (current.paymentStatus !== 'paid')
      current = await call('post', `/orders/${order.id}/mark-paid`, {
        reference: 'R-1',
      });
    expect(current.paymentStatus).toBe('paid');
    // 4 × 100 net earns 400 points.
    expect(
      (await call('get', '/store/loyalty', undefined, customer.token)).points,
    ).toBe(400);

    current = await call('post', `/orders/${order.id}/refunds`, {
      items: [{ orderItemId: line.id, quantity: 1 }],
      reason: 'Defekt',
    }).then((res) => res.order);
    expect(current.paymentStatus).toBe('partially_refunded');
    expect(current.refundedTotal).toBe(118);
    expect(await stockOf(productId)).toBe(before - 3);
    const note = await request(app.getHttpServer())
      .get(`/orders/${order.id}/refunds/${current.refunds[0].id}/credit-note`)
      .set('Authorization', `Bearer ${admin}`);
    expect(note.status).toBe(200);
    expect(note.headers['content-type']).toContain('application/pdf');
    const slip = await request(app.getHttpServer())
      .get(`/orders/${order.id}/packing-slip`)
      .set('Authorization', `Bearer ${admin}`);
    expect(slip.headers['content-type']).toContain('application/pdf');
    expect(
      (await call('get', '/store/loyalty', undefined, customer.token)).points,
    ).toBeLessThan(400);

    // More than is left can't be refunded.
    await call(
      'post',
      `/orders/${order.id}/refunds`,
      { amount: 10_000 },
      admin,
      400,
    );
  });

  it('never refunds more than was paid when two staff click at once', async () => {
    const order = await buy(1);
    await call('post', `/orders/${order.id}/mark-paid`, {});
    const total = (await call('get', `/orders/${order.id}`)).grandTotal;
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        request(app.getHttpServer())
          .post(`/orders/${order.id}/refunds`)
          .set('Authorization', `Bearer ${admin}`)
          .send({ amount: total }),
      ),
    );
    expect(results.filter((res) => res.status < 300)).toHaveLength(1);
    const after = await call('get', `/orders/${order.id}`);
    expect(after.refundedTotal).toBe(total);
    expect(after.paymentStatus).toBe('refunded');
  });

  it('handles a customer return from request to money back', async () => {
    const order = await buy(2);
    await call('post', `/orders/${order.id}/mark-paid`, {});
    const shipped = await call('post', `/orders/${order.id}/shipments`, {});
    await call(
      'patch',
      `/orders/${order.id}/shipments/${shipped.shipments[0].id}`,
      { status: 'delivered' },
    );
    const itemId = shipped.items[0].id;
    await call(
      'get',
      `/store/orders/${order.id}/returns/eligibility`,
      undefined,
      customer.token,
    );
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const photo = await request(app.getHttpServer())
      .post('/store/uploads/images')
      .set('Authorization', `Bearer ${customer.token}`)
      .attach('file', png, 'a.png');
    expect(photo.status).toBeLessThan(300);
    const create = (quantity: number, status?: number, photos?: string[]) =>
      call(
        'post',
        `/store/orders/${order.id}/returns`,
        {
          items: [{ orderItemId: itemId, quantity }],
          reason: 'damaged',
          photos,
        },
        customer.token,
        status,
      );
    await create(3, 400);
    await create(1, 400, ['https://evil.example/x.png']);
    const wanted = await create(1, undefined, [photo.body.url]);
    const list = await call('get', '/returns?status=requested');
    const id = list.data.find((row: Body) => row.orderId === order.id).id;
    expect(wanted).toBeTruthy();
    await call('post', `/returns/${id}/approve`, { note: 'Sill në dyqan' });
    const before = await stockOf(productId);
    await call('post', `/returns/${id}/receive`, { restock: true });
    expect(await stockOf(productId)).toBe(before + 1);
    const done = await call('post', `/returns/${id}/refund`, {});
    expect(done.status).toBe('refunded');
    expect(await stockOf(productId)).toBe(before + 1);
    expect((await call('get', `/orders/${order.id}`)).refundedTotal).toBe(118);
  });

  it('holds large orders for approval', async () => {
    await settings({ orderApprovalThreshold: 500 });
    const order = await buy(6);
    await settings({ orderApprovalThreshold: 100_000 });
    expect((await call('get', `/orders/${order.id}`)).awaitingApproval).toBe(
      true,
    );
    await call('post', `/orders/${order.id}/shipments`, {}, admin, 409);
    const approved = await call('post', `/orders/${order.id}/approve`, {});
    expect(approved.awaitingApproval).toBe(false);
    await call('post', `/orders/${order.id}/cancel`, { reason: 'test' });
  });

  it('pays with a gift card and points, and gives both back on cancel', async () => {
    const card = await call('post', '/gift-cards', {
      amount: 50,
      recipientEmail: `gift-${run}@example.test`,
      recipientName: 'Dhurata',
    });
    expect(card.emailed).toBe(true);
    expect(JSON.stringify(mails.at(-1))).toContain(card.code);
    await call('post', `/customers/${customer.id}/points`, {
      points: 1000,
      note: 'Test',
    });
    const points = (
      await call('get', '/store/loyalty', undefined, customer.token)
    ).points;
    const order = await buy(1, {
      giftCardCode: card.code.toLowerCase(),
      loyaltyPoints: 1000,
    });
    const seen = await call('get', `/orders/${order.id}`);
    expect(seen.giftCardTotal).toBe(50);
    expect(seen.loyaltyDiscount).toBe(10);
    expect(seen.amountDue).toBeCloseTo(seen.grandTotal - 50, 2);
    const balance = () =>
      call('post', '/store/gift-cards/balance', { code: card.code }, '');
    expect((await balance()).balance).toBe(0);
    await call('post', `/store/orders/${order.id}/cancel`, {}, customer.token);
    expect((await balance()).balance).toBe(50);
    expect(
      (await call('get', '/store/loyalty', undefined, customer.token)).points,
    ).toBe(points);
    await call('patch', `/gift-cards/${card.id}`, { active: false });
    await call(
      'post',
      '/store/gift-cards/balance',
      { code: card.code },
      '',
      404,
    );
    expect(JSON.stringify(await call('get', '/gift-cards'))).not.toContain(
      card.code,
    );
  });

  it('spends a gift card only once under concurrent checkouts', async () => {
    const card = await call('post', '/gift-cards', { amount: 100 });
    const guest = () =>
      request(app.getHttpServer())
        .post('/store/checkout/guest')
        .send({
          email: `guest-${run}@example.test`,
          name: 'Guest',
          items: [{ productId, quantity: 1 }],
          shippingAddress: address,
          shippingMethodId,
          paymentMethodId: cashId,
          giftCardCode: card.code,
        });
    await Promise.all([guest(), guest(), guest()]);
    const after = await call('get', `/gift-cards/${card.id}`);
    expect(after.balance).toBeGreaterThanOrEqual(0);
    const spent = after.transactions
      .filter((entry: Body) => entry.amount < 0)
      .reduce((sum: number, entry: Body) => sum - entry.amount, 0);
    expect(spent).toBe(100);
  });

  it('limits coupons per customer and to chosen products', async () => {
    const code = `ONCE${run}`.toUpperCase();
    await call('post', '/deals', {
      code,
      name: 'Once',
      type: 'percentage',
      value: 10,
      perCustomerLimit: 1,
      productIds: [productId],
      active: true,
    });
    const order = await buy(1, { couponCode: code });
    expect((await call('get', `/orders/${order.id}`)).discountTotal).toBe(10);
    await buy(1, { couponCode: code }, customer, 400);
    // The cancelled order frees the use again.
    await call('post', `/store/orders/${order.id}/cancel`, {}, customer.token);
    await buy(1, { couponCode: code });
  });

  it('prices delivery by zone and tax by destination', async () => {
    const zone = await call('post', '/shipping-zones', {
      name: `Zona ${run}`,
      countries: ['IS'],
      rates: [
        { shippingMethodId, price: 7, maxWeightGrams: 1000 },
        { shippingMethodId, price: 21, minWeightGrams: 1000 },
      ],
    });
    const options = (quantity: number, country: string) =>
      call(
        'post',
        '/store/cart/shipping-options',
        { items: [{ productId, quantity }], country },
        '',
      );
    const price = (list: Body) =>
      (list.data ?? list).find((row: Body) => row.id === shippingMethodId)
        ?.price;
    try {
      expect(price(await options(1, 'IS'))).toBe(7);
      expect(price(await options(4, 'IS'))).toBe(21);
      const elsewhere = await options(1, 'XK');
      expect(
        elsewhere.find((row: Body) => row.id === shippingMethodId).available,
      ).toBe(false);
    } finally {
      await call('delete', `/shipping-zones/${zone.id}`);
    }

    // Destination tax: the rule of the country, not the product's rate.
    const rule = await prisma.taxRule.create({
      data: {
        name: `IS ${run}`,
        code: `IS-${run}`,
        country: 'IS',
        rate: 24,
      },
    });
    await settings({ taxMode: 'DESTINATION' });
    try {
      const quote = await call(
        'post',
        '/store/cart/quote',
        { items: [{ productId, quantity: 1 }], country: 'IS' },
        '',
      );
      expect(quote.summary.taxTotal).toBe(24);
    } finally {
      await settings({ taxMode: 'PRODUCT' });
      await prisma.taxRule.delete({ where: { id: rule.id } });
    }
  });

  it('lets staff take, edit and assign a phone order', async () => {
    const before = await stockOf(productId);
    const order = await call('post', '/orders', {
      name: 'Telefon Klienti',
      phone: '+38344111222',
      items: [{ productId, quantity: 2 }],
      shippingAddress: address,
      shippingMethodId,
      paymentMethodId: cashId,
    });
    expect(await stockOf(productId)).toBe(before - 2);
    const edited = await call('patch', `/orders/${order.id}`, {
      items: [
        { productId, quantity: 1 },
        { productId: otherProductId, quantity: 1 },
      ],
    });
    expect(edited.items).toHaveLength(2);
    expect(await stockOf(productId)).toBe(before - 1);
    const me = await call('get', '/auth/me');
    const assigned = await call('patch', `/orders/${order.id}/assignee`, {
      userId: me.id ?? me.user.id,
    });
    expect(assigned.assignedTo).toBeTruthy();
    const freed = await call('patch', `/orders/${order.id}/assignee`, {
      userId: null,
    });
    expect(freed.assignedTo).toBeNull();
  });

  it('rewards a referral once the first order is delivered and paid', async () => {
    const { referralCode, points } = await call(
      'get',
      '/store/loyalty',
      undefined,
      customer.token,
    );
    expect(referralCode).toMatch(/^[A-Z2-9]{8}$/);
    friend = await register('friend', { referralCode });
    const order = await buy(1, {}, friend);
    await call('post', `/orders/${order.id}/mark-paid`, {});
    const shipped = await call('post', `/orders/${order.id}/shipments`, {});
    await call(
      'patch',
      `/orders/${order.id}/shipments/${shipped.shipments[0].id}`,
      { status: 'delivered' },
    );
    expect(
      (await call('get', '/store/loyalty', undefined, friend.token)).points,
    ).toBe(150);
    expect(
      (await call('get', '/store/loyalty', undefined, customer.token)).points,
    ).toBe(points + 50);
    await call(
      'post',
      '/store/auth/register',
      {
        name: 'x',
        email: `x-${run}@example.test`,
        password: 'password123',
        referralCode: 'NOTREAL1',
      },
      '',
      400,
    );
  });

  it('buys, transfers and counts stock', async () => {
    const supplier = await call('post', '/suppliers', {
      name: `Furnitor ${run}`,
    });
    const before = await stockOf(otherProductId);
    const purchase = await call('post', '/purchase-orders', {
      supplierId: supplier.id,
      warehouseId,
      items: [{ productId: otherProductId, quantity: 10, unitCost: 55 }],
    });
    await call('post', `/purchase-orders/${purchase.id}/order`, {});
    const part = await call('post', `/purchase-orders/${purchase.id}/receive`, {
      items: [{ itemId: purchase.items[0].id, quantity: 4 }],
    });
    expect(part.status).toBe('partially_received');
    const full = await call('post', `/purchase-orders/${purchase.id}/receive`, {
      updateCostPrices: true,
    });
    expect(full.status).toBe('received');
    expect(await stockOf(otherProductId)).toBe(before + 10);
    expect(
      Number(
        (await prisma.product.findUnique({ where: { id: otherProductId } }))
          .costPrice,
      ),
    ).toBe(55);

    const other = await prisma.warehouse.findFirst({
      where: { id: { not: warehouseId } },
    });
    await call('post', '/stock-transfers', {
      fromWarehouseId: warehouseId,
      toWarehouseId: other.id,
      items: [{ productId: otherProductId, quantity: 3 }],
    });
    expect(await stockOf(otherProductId)).toBe(before + 10);
    await call(
      'post',
      '/stock-transfers',
      {
        fromWarehouseId: warehouseId,
        toWarehouseId: other.id,
        items: [{ productId: otherProductId, quantity: 100_000 }],
      },
      admin,
      400,
    );

    const count = await call('post', '/stocktakes', { warehouseId: other.id });
    const detail = await call('get', `/stocktakes/${count.id}`);
    const row = detail.items.find((item: Body) => item.sku === `E2E-2-${run}`);
    await call('patch', `/stocktakes/${count.id}/counts`, {
      counts: [{ itemId: row.id, counted: 1 }],
    });
    await call('post', `/stocktakes/${count.id}/complete`, {});
    expect(await stockOf(otherProductId)).toBe(before + 8);
  });

  it('imports products from CSV and reports bad rows', async () => {
    const csv = `sku;name;basePrice;stock\nCSV-${run};Produkt CSV;12,50;5\nCSV2-${run};Keq;abc;1\n`;
    const send = (query: string) =>
      request(app.getHttpServer())
        .post(`/products/import${query}`)
        .set('Authorization', `Bearer ${admin}`)
        .attach('file', Buffer.from(csv), 'products.csv');
    const dry = await send('?dryRun=true');
    expect(dry.body).toMatchObject({ created: 1 });
    expect(dry.body.errors).toHaveLength(1);
    expect(await prisma.product.count({ where: { sku: `CSV-${run}` } })).toBe(
      0,
    );
    const real = await send('');
    expect(real.body.errors).toEqual([
      expect.objectContaining({ row: 3, sku: `CSV2-${run}` }),
    ]);
    const made = await prisma.product.findUnique({
      where: { sku: `CSV-${run}` },
    });
    expect(Number(made.basePrice)).toBe(12.5);
    expect(made.stock).toBe(5);
  });

  it('finds products without accents, with typos and in other languages', async () => {
    const find = async (search: string) => {
      const res = await call(
        'get',
        `/store/products?search=${encodeURIComponent(search)}`,
        undefined,
        '',
      );
      return res.data.map((row: Body) => row.id) as string[];
    };
    expect(await find(`cante zgjedhje 1 ${run}`)).toContain(productId);
    expect(await find(`handbag 1 ${run}`)).toContain(productId);
    const english = await request(app.getHttpServer())
      .get(`/store/products/${productId}`)
      .set('Accept-Language', 'en');
    expect(english.body.name).toBe(`Handbag 1 ${run}`);
    await call('get', '/store/search/suggestions?q=can', undefined, '');
    await call('get', '/store/filters', undefined, '');
    await call(
      'get',
      `/store/products/${productId}/bought-together`,
      undefined,
      '',
    );
  });

  it('sends each stock, price and cart reminder once', async () => {
    await call(
      'post',
      '/store/alerts',
      { productId, type: 'back_in_stock' },
      customer.token,
      409,
    );
    await call(
      'post',
      '/store/alerts',
      { productId, type: 'price_drop' },
      customer.token,
    );
    await call(
      'post',
      '/store/alerts',
      { productId, type: 'price_drop' },
      customer.token,
    );
    const alerts = await call(
      'get',
      '/store/alerts',
      undefined,
      customer.token,
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0].product.id).toBe(productId);
    expect(await reminders.sendAlerts()).toBe(0);
    await call('patch', `/products/${productId}`, { discountPrice: 80 });
    expect(await reminders.sendAlerts()).toBe(1);
    expect(await reminders.sendAlerts()).toBe(0);
    await call('patch', `/products/${productId}`, { discountPrice: null });

    await call('delete', '/store/cart', undefined, customer.token);
    await call(
      'post',
      '/store/cart/items',
      { productId, quantity: 1 },
      customer.token,
    );
    const mine = () =>
      mails.filter((mail) => mail.to === customer.email).length;
    const before = mine();
    await reminders.remindCarts();
    expect(mine()).toBe(before);
    const later = new Date(Date.now() + 25 * 3_600_000);
    await reminders.remindCarts(later);
    expect(mine()).toBe(before + 1);
    await reminders.remindCarts(later);
    expect(mine()).toBe(before + 1);
  });

  it('keeps recently viewed products and repeats an order', async () => {
    for (const id of [productId, otherProductId])
      await call(
        'post',
        '/store/recently-viewed',
        { productId: id },
        customer.token,
      );
    const seen = await call(
      'get',
      '/store/recently-viewed',
      undefined,
      customer.token,
    );
    expect(seen.map((row: Body) => row.id)).toEqual([
      otherProductId,
      productId,
    ]);
    const order = await buy(2);
    const cart = await call(
      'post',
      `/store/orders/${order.id}/reorder`,
      undefined,
      customer.token,
    );
    expect(JSON.stringify(cart)).toContain(productId);
    await call(
      'post',
      `/store/orders/${order.id}/reorder`,
      undefined,
      friend.token,
      404,
    );
  });

  it('runs a support conversation', async () => {
    const ticket = await call(
      'post',
      '/store/support/tickets',
      { subject: 'Ku është porosia?', message: 'Përshëndetje' },
      customer.token,
    );
    await call(
      'get',
      `/store/support/tickets/${ticket.id}`,
      undefined,
      friend.token,
      404,
    );
    const answered = await call(
      'post',
      `/support/tickets/${ticket.id}/messages`,
      { message: 'Po vjen nesër' },
    );
    expect(answered.status).toBe('waiting_customer');
    const again = await call(
      'post',
      `/store/support/tickets/${ticket.id}/messages`,
      { message: 'Faleminderit' },
      customer.token,
    );
    expect(again.status).toBe('open');
    expect(again.messages.map((row: Body) => row.fromStaff)).toEqual([
      false,
      true,
      false,
    ]);
    await call('patch', `/support/tickets/${ticket.id}`, { status: 'closed' });
    expect(
      (await call('get', '/support/tickets?status=closed')).data[0].id,
    ).toBe(ticket.id);
  });

  it('publishes pages with versions, and questions, in the asked language', async () => {
    const slug = `kushtet-${run}`;
    const page = await call('post', '/pages', {
      slug,
      title: 'Kushtet',
      body: 'Teksti',
      translations: { en: { title: 'Terms', body: 'Text' } },
    });
    await call('get', `/store/pages/${slug}`, undefined, '', 404);
    await call('patch', `/pages/${page.id}`, { published: true });
    const changed = await call('patch', `/pages/${page.id}`, {
      body: 'Teksti i ri',
    });
    expect(changed.version).toBe(2);
    const english = await request(app.getHttpServer())
      .get(`/store/pages/${slug}`)
      .set('Accept-Language', 'en');
    expect(english.body).toMatchObject({ title: 'Terms', version: 2 });
    const faq = await call('post', '/faqs', { question: 'P?', answer: 'Po' });
    expect(
      (await call('get', '/store/faqs', undefined, '')).some(
        (row: Body) => row.id === faq.id,
      ),
    ).toBe(true);
    await call('delete', `/faqs/${faq.id}`);
    await call('delete', `/pages/${page.id}`);
  });

  it('answers a review', async () => {
    const review = await call('post', '/reviews', {
      productId,
      customerName: 'A',
      rating: 5,
      content: 'Mirë',
    });
    const replied = await call('post', `/reviews/${review.id}/reply`, {
      reply: 'Faleminderit!',
    });
    expect(replied.reply).toBe('Faleminderit!');
    await call('patch', `/reviews/${review.id}`, { status: 'approved' });
    const shown = await call(
      'get',
      `/store/products/${productId}/reviews`,
      undefined,
      '',
    );
    expect(JSON.stringify(shown)).toContain('Faleminderit!');
  });

  it('reports figures that add up', async () => {
    const sales = await call('get', '/reports/sales');
    expect(sales.totals.net).toBeCloseTo(
      sales.totals.gross - sales.totals.refunds,
      1,
    );
    const direct = await prisma.order.aggregate({
      where: {
        paidAt: { not: null },
        paymentStatus: { in: ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'] },
        createdAt: { gte: new Date(sales.from) },
      },
      _sum: { grandTotal: true },
    });
    expect(sales.totals.gross).toBeCloseTo(Number(direct._sum.grandTotal), 1);
    const profit = await call('get', '/reports/profit');
    const line = profit.data.find((row: Body) => row.productId === productId);
    expect(line.profit).toBeCloseTo(line.revenue - line.cost, 1);
    expect(line.cost).toBe(line.units * 60);
    for (const name of ['tax', 'coupons', 'inventory'])
      expect((await call('get', `/reports/${name}`)).totals).toBeTruthy();
    await call('get', '/reports/sales?from=2020-01-01', undefined, admin, 400);
    for (const report of ['sales', 'profit', 'tax', 'coupons', 'inventory'])
      expect(
        JSON.stringify(await call('post', '/reports/export', { report })),
      ).toContain('.csv');
  });

  describe('sign in with Google', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const token = (claims: object, key = privateKey) =>
      new JwtService({}).sign(
        {
          iss: 'https://accounts.google.com',
          aud: 'e2e-google-client',
          email_verified: true,
          ...claims,
        },
        {
          privateKey: key.export({ type: 'pkcs8', format: 'pem' }),
          algorithm: 'RS256',
          keyid: 'k1',
          expiresIn: '5m',
        },
      );
    const signIn = (idToken: string, status?: number) =>
      call(
        'post',
        '/store/auth/social',
        { provider: 'google', idToken },
        '',
        status,
      );
    let fetched: jest.SpyInstance;
    beforeAll(() => {
      fetched = jest.spyOn(global, 'fetch').mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }],
            }),
          ),
        ),
      );
    });
    afterAll(() => fetched.mockRestore());

    it('creates, finds and deletes an account; refuses forged tokens', async () => {
      const sub = randomUUID();
      const email = `social-${run}@example.test`;
      const first = await signIn(token({ sub, email, name: 'Sociale' }));
      expect(first.created).toBe(true);
      expect(first.customer.hasPassword).toBe(false);
      const second = await signIn(token({ sub, email: 'new@example.test' }));
      expect(second.created).toBe(false);
      expect(second.customer.id).toBe(first.customer.id);

      const forged = generateKeyPairSync('rsa', { modulusLength: 2048 });
      await signIn(token({ sub, email }, forged.privateKey), 401);
      await signIn(token({ sub, email, aud: 'another-app' }), 401);
      await signIn(token({ sub, email, iss: 'https://evil.example' }), 401);
      await signIn(
        token({ sub: randomUUID(), email, email_verified: false }),
        400,
      );

      const data = await call(
        'get',
        '/store/auth/me/export',
        undefined,
        first.tokens.accessToken,
      );
      expect(data.customer.email).toBe(email);
      expect(JSON.stringify(data)).not.toContain('passwordHash');
    });

    it('locks out whoever registered the address without proving it', async () => {
      const victim = await register('victim');
      const res = await signIn(
        token({ sub: randomUUID(), email: victim.email }),
      );
      expect(res.customer.id).toBe(victim.id);
      expect(res.customer.hasPassword).toBe(false);
      await call(
        'post',
        '/store/auth/login',
        { email: victim.email, password: 'password123' },
        '',
        401,
      );
    });
  });

  it('exports and erases a customer', async () => {
    const data = await call(
      'get',
      '/store/auth/me/export',
      undefined,
      customer.token,
    );
    expect(data.customer.orders.length).toBeGreaterThan(3);
    const text = JSON.stringify(data);
    for (const secret of ['passwordHash', 'costPrice', 'internalNotes'])
      expect(text).not.toContain(secret);
    await call(
      'delete',
      '/store/auth/me',
      { password: 'password123' },
      customer.token,
    );
    const row = await prisma.customer.findUnique({
      where: { id: customer.id },
      include: { tickets: true, loyaltyEntries: true, identities: true },
    });
    expect(row.email).not.toContain(run);
    expect(row).toMatchObject({
      loyaltyPoints: 0,
      tickets: [],
      loyaltyEntries: [],
      identities: [],
    });
  });
});
