import { applyStockDelta } from '../inventory/stock-ledger';
import { UnpaidOrdersService } from './unpaid-orders.service';

jest.mock('../inventory/stock-ledger', () => ({
  applyStockDelta: jest.fn().mockResolvedValue(null),
}));

const overdue = {
  id: 'order-1',
  number: 'ORD-1',
  customerId: 'cust-1',
  status: 'PENDING',
  paymentStatus: 'PENDING',
  paymentProvider: 'stripe',
  paymentIntentId: 'pi_1',
  couponCode: 'SAVE',
  items: [{ productId: 'p1', variantId: null, quantity: 2 }],
  timeline: [{ metadata: { stockReserved: true } }],
};

const setup = () => {
  const tx = {
    order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    coupon: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    emailJob: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    couponRedemption: {
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    orderTimelineEvent: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    order: { findMany: jest.fn().mockResolvedValue([overdue]) },
    $transaction: jest.fn((callback: any) => callback(tx)),
  };
  const gateway = {
    enabled: true,
    cancelPaymentIntent: jest.fn().mockResolvedValue({}),
    retrievePaymentIntent: jest.fn(),
  };
  const payments = {
    unpaidTimeoutMinutes: 30,
    applyEvent: jest.fn().mockResolvedValue(true),
  };
  const notifier = { notify: jest.fn().mockResolvedValue({}) };
  const service = new UnpaidOrdersService(
    prisma as any,
    gateway as any,
    payments as any,
    notifier as any,
  );
  return { service, prisma, tx, gateway, payments, notifier };
};

describe('UnpaidOrdersService', () => {
  beforeEach(() => jest.mocked(applyStockDelta).mockClear());

  it('cancels overdue unpaid orders, releasing stock and the coupon', async () => {
    const { service, prisma, tx, gateway, notifier } = setup();
    const now = new Date('2026-12-21T12:00:00Z');
    await expect(service.sweep(now)).resolves.toBe(1);

    expect(prisma.order.findMany.mock.calls[0][0].where).toEqual({
      paymentProvider: 'stripe',
      status: 'PENDING',
      paymentStatus: { in: ['PENDING', 'FAILED'] },
      paymentDueAt: { lt: now },
    });
    expect(gateway.cancelPaymentIntent).toHaveBeenCalledWith('pi_1');
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'order-1',
        status: 'PENDING',
        paymentStatus: { in: ['PENDING', 'FAILED'] },
      },
      data: { status: 'CANCELLED', paymentDueAt: null },
    });
    expect(applyStockDelta).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ productId: 'p1', delta: 2, type: 'RETURN' }),
    );
    expect(tx.coupon.updateMany).toHaveBeenCalled();
    expect(notifier.notify).toHaveBeenCalledWith(
      'cust-1',
      expect.objectContaining({
        text: { key: 'orderCancelled', params: { number: 'ORD-1' } },
      }),
    );
  });

  it('records the payment instead of cancelling when it went through meanwhile', async () => {
    const { service, tx, gateway, payments } = setup();
    gateway.cancelPaymentIntent.mockRejectedValue(new Error('succeeded'));
    gateway.retrievePaymentIntent.mockResolvedValue({
      id: 'pi_1',
      status: 'succeeded',
    });
    await expect(service.sweep()).resolves.toBe(0);
    expect(payments.applyEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'payment_intent.succeeded' }),
    );
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('waits while a payment is processing', async () => {
    const { service, tx, gateway } = setup();
    gateway.cancelPaymentIntent.mockRejectedValue(new Error('processing'));
    gateway.retrievePaymentIntent.mockResolvedValue({
      id: 'pi_1',
      status: 'processing',
    });
    await expect(service.sweep()).resolves.toBe(0);
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('skips an order someone else changed first', async () => {
    const { service, tx, notifier } = setup();
    tx.order.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.sweep()).resolves.toBe(0);
    expect(applyStockDelta).not.toHaveBeenCalled();
    expect(notifier.notify).not.toHaveBeenCalled();
  });
});
