import {
  BadGatewayException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OrderPaymentsService } from './order-payments.service';

const order = (overrides: Record<string, unknown> = {}) => ({
  id: 'order-1',
  number: 'ORD-1',
  customerId: 'cust-1',
  status: 'PENDING',
  paymentStatus: 'PENDING',
  paymentProvider: 'stripe',
  paymentIntentId: 'pi_1',
  grandTotal: 125.5,
  guestEmail: null,
  guestName: null,
  customer: { email: 'c@ag-market.com', name: 'Cee' },
  ...overrides,
});

const intent = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'pi_1',
    status: 'succeeded',
    amount: 12550,
    amount_received: 12550,
    currency: 'eur',
    client_secret: 'pi_1_secret_x',
    metadata: { orderId: 'order-1', orderNumber: 'ORD-1' },
    last_payment_error: null,
    ...overrides,
  }) as any;

const event = (type: string, object: any, id = 'evt_1') =>
  ({ id, type, data: { object } }) as any;

const setup = (current: any = order()) => {
  const prisma: Record<string, any> = {
    order: {
      findUnique: jest.fn().mockResolvedValue(current),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    orderTimelineEvent: { create: jest.fn().mockResolvedValue({}) },
    paymentWebhookEvent: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
    },
    customer: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'cust-1',
        email: 'c@ag-market.com',
        name: 'Cee',
        stripeCustomerId: 'cus_1',
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    appSettings: {
      findUnique: jest.fn().mockResolvedValue({ currency: 'EUR' }),
    },
  };
  prisma.$transaction = jest.fn((callback: any) => callback(prisma));
  const gateway = {
    enabled: true,
    publishableKey: 'pk_test_1',
    createPaymentIntent: jest.fn().mockResolvedValue(
      intent({
        id: 'pi_new',
        status: 'requires_payment_method',
        client_secret: 'pi_new_secret',
      }),
    ),
    retrievePaymentIntent: jest.fn(),
    cancelPaymentIntent: jest.fn().mockResolvedValue({}),
    refund: jest.fn().mockResolvedValue({ id: 're_1' }),
    createCustomer: jest.fn().mockResolvedValue({ id: 'cus_new' }),
    createEphemeralKey: jest.fn().mockResolvedValue({ secret: 'ek_1' }),
  };
  const config = { get: jest.fn().mockReturnValue(undefined) };
  const notifier = { notify: jest.fn().mockResolvedValue({}) };
  const staff = { notify: jest.fn().mockResolvedValue(undefined) };
  const service = new OrderPaymentsService(
    prisma as any,
    gateway as any,
    config as any,
    notifier as any,
    staff as any,
  );
  return { service, prisma, gateway, config, notifier, staff };
};

describe('OrderPaymentsService', () => {
  describe('webhook events', () => {
    it('acknowledges event types it does not use, without touching the database', async () => {
      const { service, prisma } = setup();
      await expect(
        service.handleEvent(event('charge.updated', {})),
      ).resolves.toEqual({ received: true, ignored: true });
      expect(prisma.paymentWebhookEvent.create).not.toHaveBeenCalled();
    });

    it('marks the order paid, adds a timeline entry and notifies the customer', async () => {
      const { service, prisma, notifier } = setup();
      await expect(
        service.handleEvent(event('payment_intent.succeeded', intent())),
      ).resolves.toEqual({ received: true, duplicate: false });

      expect(prisma.paymentWebhookEvent.create).toHaveBeenCalledWith({
        data: {
          id: 'evt_1',
          provider: 'stripe',
          type: 'payment_intent.succeeded',
        },
      });
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'order-1', paymentStatus: { in: ['PENDING', 'FAILED'] } },
        data: expect.objectContaining({
          paymentStatus: 'PAID',
          paidAt: expect.any(Date),
          paymentIntentId: 'pi_1',
          paymentDueAt: null,
        }),
      });
      expect(prisma.orderTimelineEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ orderId: 'order-1', status: 'PAID' }),
      });
      expect(notifier.notify).toHaveBeenCalledWith(
        'cust-1',
        expect.objectContaining({
          text: { key: 'paymentReceived', params: { number: 'ORD-1' } },
          module: 'orders',
          targetId: 'order-1',
        }),
      );
    });

    it('ignores a redelivered event', async () => {
      const { service, prisma, notifier } = setup();
      prisma.paymentWebhookEvent.findUnique.mockResolvedValue({ id: 'evt_1' });
      await expect(
        service.handleEvent(event('payment_intent.succeeded', intent())),
      ).resolves.toEqual({ received: true, duplicate: true });
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('treats a concurrent duplicate delivery as already applied', async () => {
      const { service, prisma, notifier } = setup();
      prisma.paymentWebhookEvent.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'evt_1' });
      prisma.$transaction.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('dup', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      await expect(
        service.handleEvent(event('payment_intent.succeeded', intent())),
      ).resolves.toEqual({ received: true, duplicate: true });
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('does nothing more for an order that is already paid by the same intent', async () => {
      const { service, prisma, gateway, notifier } = setup(
        order({ paymentStatus: 'PAID' }),
      );
      await service.handleEvent(event('payment_intent.succeeded', intent()));
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(gateway.refund).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('refunds a second payment of an order that is already paid', async () => {
      const { service, gateway } = setup(order({ paymentStatus: 'PAID' }));
      await service.handleEvent(
        event('payment_intent.succeeded', intent({ id: 'pi_2' })),
      );
      expect(gateway.refund).toHaveBeenCalledWith('pi_2', 'refund:pi_2');
    });

    it('refunds a payment that arrives after the order was cancelled', async () => {
      const { service, prisma, gateway, notifier } = setup(
        order({ status: 'CANCELLED' }),
      );
      await service.handleEvent(event('payment_intent.succeeded', intent()));
      expect(prisma.order.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ paymentStatus: 'REFUNDED' }),
        }),
      );
      expect(gateway.refund).toHaveBeenCalledWith('pi_1', 'refund:pi_1');
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('marks a failed payment and alerts staff with number, amount and reason', async () => {
      const { service, prisma, staff } = setup();
      await service.handleEvent(
        event(
          'payment_intent.payment_failed',
          intent({
            status: 'requires_payment_method',
            last_payment_error: { message: 'Your card was declined.' },
          }),
        ),
      );
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'order-1', paymentStatus: 'PENDING', status: 'PENDING' },
        data: {
          paymentStatus: 'FAILED',
          paymentFailureReason: 'Your card was declined.',
        },
      });
      expect(staff.notify).toHaveBeenCalledWith({
        text: {
          key: 'paymentFailed',
          params: {
            number: 'ORD-1',
            amount: '125.50 EUR',
            reason: 'Your card was declined.',
          },
        },
        module: 'orders',
        targetId: 'order-1',
        audience: { module: 'orders', action: 'update' },
        data: { paymentFailed: true },
      });
    });

    it('alerts staff only once when a payment fails again', async () => {
      const { service, prisma, staff } = setup(
        order({ paymentStatus: 'FAILED' }),
      );
      prisma.order.updateMany.mockResolvedValueOnce({ count: 0 });
      await service.handleEvent(
        event(
          'payment_intent.payment_failed',
          intent({ status: 'requires_payment_method' }),
        ),
      );
      expect(staff.notify).not.toHaveBeenCalled();
      expect(prisma.orderTimelineEvent.create).not.toHaveBeenCalled();
    });

    it('ignores failures of an intent the order no longer uses', async () => {
      const { service, prisma, staff } = setup(
        order({ paymentIntentId: 'pi_9' }),
      );
      await service.handleEvent(
        event('payment_intent.payment_failed', intent()),
      );
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(staff.notify).not.toHaveBeenCalled();
    });

    it('ignores payments that match no order', async () => {
      const { service, prisma } = setup(null);
      await expect(
        service.handleEvent(event('payment_intent.succeeded', intent())),
      ).resolves.toEqual({ received: true, duplicate: false });
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('startPayment', () => {
    it('returns null for offline orders', async () => {
      const { service, gateway } = setup(order({ paymentProvider: null }));
      await expect(service.startPayment('order-1')).resolves.toBeNull();
      expect(gateway.createPaymentIntent).not.toHaveBeenCalled();
    });

    it('creates a PaymentIntent for the total in cents and returns Payment Sheet params', async () => {
      const { service, gateway, prisma } = setup(
        order({ paymentIntentId: null }),
      );
      const params = await service.startPayment('order-1');
      expect(gateway.createPaymentIntent).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 12550,
          currency: 'eur',
          orderId: 'order-1',
          orderNumber: 'ORD-1',
          email: 'c@ag-market.com',
          customer: 'cus_1',
        }),
        'order:order-1:after:none',
      );
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'order-1', paymentStatus: { in: ['PENDING', 'FAILED'] } },
        data: { paymentIntentId: 'pi_new' },
      });
      expect(params).toEqual({
        provider: 'stripe',
        paymentIntentId: 'pi_new',
        clientSecret: 'pi_new_secret',
        publishableKey: 'pk_test_1',
        customerId: 'cus_1',
        ephemeralKey: 'ek_1',
      });
    });

    it('reuses an intent that can still be paid', async () => {
      const { service, gateway } = setup(order({ paymentStatus: 'FAILED' }));
      gateway.retrievePaymentIntent.mockResolvedValue(
        intent({ status: 'requires_payment_method' }),
      );
      const params = await service.startPayment('order-1');
      expect(gateway.createPaymentIntent).not.toHaveBeenCalled();
      expect(params?.clientSecret).toBe('pi_1_secret_x');
    });

    it('replaces a cancelled intent with a new one', async () => {
      const { service, gateway } = setup();
      gateway.retrievePaymentIntent.mockResolvedValue(
        intent({ status: 'canceled' }),
      );
      await service.startPayment('order-1');
      expect(gateway.createPaymentIntent).toHaveBeenCalledWith(
        expect.anything(),
        'order:order-1:after:pi_1',
      );
    });

    it('records a payment that already went through instead of charging again', async () => {
      const { service, gateway, prisma } = setup();
      gateway.retrievePaymentIntent.mockResolvedValue(
        intent({ status: 'succeeded' }),
      );
      await expect(service.startPayment('order-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(prisma.paymentWebhookEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ id: 'sync:pi_1' }),
      });
      expect(gateway.createPaymentIntent).not.toHaveBeenCalled();
    });

    it.each([
      ['paid', { paymentStatus: 'PAID' }],
      ['cancelled', { status: 'CANCELLED' }],
    ])('refuses an order that is %s', async (_label, overrides) => {
      const { service } = setup(order(overrides));
      await expect(service.startPayment('order-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('answers 503 when Stripe fails', async () => {
      const { service, gateway } = setup(order({ paymentIntentId: null }));
      gateway.createPaymentIntent.mockRejectedValue(new Error('stripe down'));
      await expect(service.startPayment('order-1')).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });

    it('pays guest orders without a Stripe customer', async () => {
      const { service, gateway } = setup(
        order({
          customerId: null,
          customer: null,
          guestEmail: 'guest@x.test',
          paymentIntentId: null,
        }),
      );
      const params = await service.startPayment('order-1');
      expect(gateway.createPaymentIntent.mock.calls[0][0]).toMatchObject({
        email: 'guest@x.test',
        customer: undefined,
      });
      expect(params).not.toHaveProperty('ephemeralKey');
    });
  });

  describe('refunds and cancellations', () => {
    it('refunds a Stripe-paid order with an idempotency key', async () => {
      const { service, gateway } = setup();
      await expect(
        service.refundPaidOrder(order({ paymentStatus: 'PAID' })),
      ).resolves.toEqual({ refundId: 're_1' });
      expect(gateway.refund).toHaveBeenCalledWith('pi_1', 'refund:order-1');
    });

    it('does not call Stripe for unpaid or offline orders', async () => {
      const { service, gateway } = setup();
      await expect(service.refundPaidOrder(order())).resolves.toBeNull();
      await expect(
        service.refundPaidOrder(
          order({ paymentProvider: null, paymentStatus: 'PAID' }),
        ),
      ).resolves.toBeNull();
      expect(gateway.refund).not.toHaveBeenCalled();
    });

    it('fails with 502 when Stripe refuses the refund', async () => {
      const { service, gateway } = setup();
      gateway.refund.mockRejectedValue(new Error('nope'));
      await expect(
        service.refundPaidOrder(order({ paymentStatus: 'PAID' })),
      ).rejects.toBeInstanceOf(BadGatewayException);
    });

    it('cancels the open intent of an unpaid order', async () => {
      const { service, gateway } = setup();
      await expect(service.settleCancellation(order())).resolves.toEqual({
        refunded: false,
      });
      expect(gateway.cancelPaymentIntent).toHaveBeenCalledWith('pi_1');
    });

    it('refunds when the customer paid just before cancelling', async () => {
      const { service, gateway } = setup();
      gateway.cancelPaymentIntent.mockRejectedValue(
        new Error('already succeeded'),
      );
      gateway.retrievePaymentIntent.mockResolvedValue(
        intent({ status: 'succeeded' }),
      );
      await expect(service.settleCancellation(order())).resolves.toEqual({
        refunded: true,
        refundId: 're_1',
      });
    });
  });

  it('uses a 30-minute payment window unless configured', () => {
    const { service, config } = setup();
    const now = new Date('2026-12-21T10:00:00Z');
    expect(service.paymentDueAt(now)).toEqual(new Date('2026-12-21T10:30:00Z'));
    config.get.mockReturnValue('0');
    expect(service.paymentDueAt(now)).toBeNull();
  });
});
