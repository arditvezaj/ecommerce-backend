/** Card orders, refunds and Stripe webhooks against Postgres, with a fake Stripe. See db-app.ts. */
import { randomUUID } from 'crypto';
import request from 'supertest';
import { describeWithDatabase, startApp, type Body } from './db-app';

const run = randomUUID().slice(0, 8);

describeWithDatabase('card payments against Postgres (e2e)', () => {
  jest.setTimeout(60_000);
  let started: Awaited<ReturnType<typeof startApp>>;
  let admin: string;
  let productId: string;
  const refunds: Array<{ intent: string; amount?: number }> = [];
  let refuse = false;
  const stripe = {
    enabled: true,
    publishableKey: 'pk_test',
    webhookConfigured: true,
    constructEvent: (payload: Buffer) => JSON.parse(payload.toString()),
    createPaymentIntent: (input: { amount: number; currency: string }) =>
      Promise.resolve({
        id: `pi_${randomUUID()}`,
        client_secret: 'secret',
        status: 'requires_payment_method',
        ...input,
      }),
    retrievePaymentIntent: () => Promise.reject(new Error('unused')),
    cancelPaymentIntent: (id: string) => Promise.resolve({ id }),
    refund: (intent: string, _key: string, amount?: number) => {
      if (refuse) return Promise.reject(new Error('card_declined'));
      refunds.push({ intent, amount });
      return Promise.resolve({ id: `re_${randomUUID()}` });
    },
  };
  const event = async (type: string, object: object, id = randomUUID()) => {
    const res = await request(started.app.getHttpServer())
      .post('/store/payments/stripe/webhook')
      .set('stripe-signature', 'x')
      .send({ id: `evt_${id}`, type, data: { object } });
    expect(res.status).toBe(200);
    return res.body;
  };
  const order = (id: string) =>
    started.call('get', `/orders/${id}`, undefined, admin);
  const paidOrder = async (extra: object = {}) => {
    const { prisma, call } = started;
    const placed = await call('post', '/store/checkout/guest', {
      email: `card-${run}@example.test`,
      name: 'Kartë',
      items: [{ productId, quantity: 2 }],
      shippingAddress: {
        name: 'Kartë',
        line1: 'Rruga 1',
        city: 'Prishtinë',
        country: 'XK',
      },
      shippingMethodId: (
        await prisma.shippingMethod.findFirst({ where: { code: 'EXPRESS' } })
      ).id,
      paymentMethodId: (
        await prisma.paymentMethod.findFirst({ where: { code: 'CARD' } })
      ).id,
      ...extra,
    });
    const row = await prisma.order.findUnique({ where: { id: placed.id } });
    await event('payment_intent.succeeded', {
      id: row.paymentIntentId,
      amount: Math.round(
        (Number(row.grandTotal) - Number(row.giftCardTotal)) * 100,
      ),
      amount_received: Math.round(
        (Number(row.grandTotal) - Number(row.giftCardTotal)) * 100,
      ),
      currency: 'eur',
      status: 'succeeded',
      metadata: { orderId: row.id },
    });
    return { id: placed.id as string, intent: row.paymentIntentId as string };
  };

  beforeAll(async () => {
    started = await startApp({ stripe });
    admin = (
      await started.call('post', '/auth/login', {
        email: 'admin@ag-market.com',
        password: 'password123',
      })
    ).tokens.accessToken;
    productId = (
      await started.call(
        'post',
        '/products',
        {
          name: `Kartë ${run}`,
          sku: `CARD-${run}`,
          status: 'active',
          basePrice: 50,
          taxRate: 18,
          stock: 50,
        },
        admin,
      )
    ).id;
  });
  afterAll(() => started?.close());

  it('refunds part of a card payment, then only what is left', async () => {
    const { id, intent } = await paidOrder();
    const before = await order(id);
    expect(before.paymentStatus).toBe('paid');
    // 2 × 50 + 18% + 5 delivery
    expect(before.grandTotal).toBe(123);
    await started.call(
      'post',
      `/orders/${id}/refunds`,
      { items: [{ orderItemId: before.items[0].id, quantity: 1 }] },
      admin,
    );
    expect(refunds.at(-1)).toEqual({ intent, amount: 5900 });
    await started.call('post', `/orders/${id}/refund`, {}, admin);
    const after = await order(id);
    expect(after.paymentStatus).toBe('refunded');
    expect(after.refundedTotal).toBe(123);
    const mine = refunds.filter((row) => row.intent === intent);
    // The last call either names the rest or leaves "everything left" to Stripe.
    expect([undefined, 6400]).toContain(mine.at(-1)?.amount);
  });

  it('changes nothing when Stripe refuses the refund', async () => {
    const { id } = await paidOrder();
    refuse = true;
    await started.call(
      'post',
      `/orders/${id}/refunds`,
      { amount: 10 },
      admin,
      502,
    );
    refuse = false;
    const after = await order(id);
    expect(after.refundedTotal).toBe(0);
    expect(after.paymentStatus).toBe('paid');
  });

  it('gives money back to the card first and never more than it paid', async () => {
    const card = await started.call(
      'post',
      '/gift-cards',
      { amount: 23 },
      admin,
    );
    const { id, intent } = await paidOrder({ giftCardCode: card.code });
    await started.call('post', `/orders/${id}/refund`, {}, admin);
    const toCard = refunds
      .filter((row) => row.intent === intent)
      .reduce((sum, row) => sum + (row.amount ?? 10_000), 0);
    expect(toCard).toBe(10_000);
    const after = await started.call(
      'get',
      `/gift-cards/${card.id}`,
      undefined,
      admin,
    );
    expect(after.balance).toBe(23);
  });

  it('records refunds and disputes made at Stripe once', async () => {
    const { id, intent } = await paidOrder();
    const external = {
      id: `re_${run}`,
      payment_intent: intent,
      amount: 2000,
      status: 'succeeded',
      metadata: {},
    };
    await event('refund.created', external);
    await event('refund.created', external);
    let after = await order(id);
    expect(after.refundedTotal).toBe(20);
    expect(after.paymentStatus).toBe('partially_refunded');
    // Our own refunds are already recorded when Stripe reports them.
    await event('refund.created', {
      ...external,
      id: `re_own_${run}`,
      metadata: { source: 'api' },
    });
    await event('charge.dispute.created', {
      status: 'needs_response',
      payment_intent: intent,
    });
    after = await order(id);
    expect(after.refundedTotal).toBe(20);
    expect(after.disputeStatus).toBe('needs_response');
  });
});
