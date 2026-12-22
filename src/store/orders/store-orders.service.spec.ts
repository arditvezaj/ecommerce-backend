import {
  BadGatewayException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { applyStockDelta } from '../../inventory/stock-ledger';
import { sha256 } from '../auth/customer-auth-codes.service';
import { canCustomerCancel } from '../common/store-presenters';
import { StoreOrdersService } from './store-orders.service';

jest.mock('../../inventory/stock-ledger', () => ({
  applyStockDelta: jest.fn().mockResolvedValue(null),
}));

const GUEST_TOKEN = 'guest-secret-token';

const order = {
  id: 'order-1',
  number: 'ORD-1',
  customerId: 'cust-1',
  status: 'PENDING',
  paymentStatus: 'PENDING',
  paymentProvider: null as string | null,
  paymentIntentId: null as string | null,
  fulfillmentStatus: 'UNFULFILLED',
  couponCode: 'SAVE',
  subtotal: 10,
  grandTotal: 10,
  guestAccessTokenHash: null as string | null,
  items: [{ id: 'i1', productId: 'p1', variantId: null, quantity: 3 }],
  timeline: [{ status: 'PENDING', metadata: { stockReserved: true } }],
};

const setup = (existing: Record<string, unknown> = order) => {
  const tx = {
    order: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest
        .fn()
        .mockResolvedValue({ ...existing, status: 'CANCELLED' }),
    },
    coupon: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    emailJob: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    couponRedemption: {
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    orderTimelineEvent: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    order: {
      findFirst: jest.fn().mockResolvedValue(existing),
      findUnique: jest.fn().mockResolvedValue(existing),
      findUniqueOrThrow: jest.fn().mockResolvedValue(existing),
    },
    $transaction: jest.fn((callback: any) => callback(tx)),
  };
  const notifier = { notify: jest.fn().mockResolvedValue({}) };
  const store = {
    methodNames: jest
      .fn()
      .mockResolvedValue({ shipping: new Map(), payment: new Map() }),
  };
  const payments = {
    settleCancellation: jest.fn().mockResolvedValue({ refunded: false }),
    startPayment: jest.fn().mockResolvedValue({
      provider: 'stripe',
      clientSecret: 'pi_1_secret',
    }),
  };
  const service = new StoreOrdersService(
    prisma as any,
    { write: jest.fn() } as any,
    notifier as any,
    store as any,
    payments as any,
  );
  return { service, prisma, tx, notifier, payments };
};

describe('StoreOrdersService', () => {
  beforeEach(() => jest.mocked(applyStockDelta).mockClear());

  it("hides other customers' orders as not found", async () => {
    const { service, prisma } = setup();
    prisma.order.findFirst.mockResolvedValue(null);
    await expect(service.get('cust-2', 'order-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-1', customerId: 'cust-2' },
      }),
    );
  });

  it('cancels a pending order, restocks items, releases the coupon and notifies', async () => {
    const { service, tx, notifier } = setup();
    const result = await service.cancel('cust-1', 'order-1', 'Changed my mind');
    expect(applyStockDelta).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ productId: 'p1', delta: 3, type: 'RETURN' }),
    );
    expect(tx.coupon.updateMany).toHaveBeenCalled();
    expect(tx.orderTimelineEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'CANCELLED',
          note: 'Changed my mind',
        }),
      }),
    );
    expect(notifier.notify).toHaveBeenCalled();
    expect(result.status).toBe('cancelled');
  });

  it('does not restock or release a coupon for orders that never took any', async () => {
    const { service, tx } = setup({ ...order, timeline: [] });
    await service.cancel('cust-1', 'order-1', undefined);
    expect(applyStockDelta).not.toHaveBeenCalled();
    expect(tx.coupon.updateMany).not.toHaveBeenCalled();
  });

  it('refuses to cancel once the order has progressed', async () => {
    const { service, tx } = setup();
    tx.order.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.cancel('cust-1', 'order-1', undefined),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(applyStockDelta).not.toHaveBeenCalled();
  });

  it('refuses before touching the payment when the rules forbid cancelling', async () => {
    const { service, payments } = setup({
      ...order,
      status: 'PROCESSING',
      paymentStatus: 'PAID',
    });
    await expect(
      service.cancel('cust-1', 'order-1', undefined),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(payments.settleCancellation).not.toHaveBeenCalled();
  });

  it('refunds a card-paid order when the customer cancels it', async () => {
    const paid = {
      ...order,
      paymentProvider: 'stripe',
      paymentStatus: 'PAID',
      paymentIntentId: 'pi_1',
    };
    const { service, payments, tx } = setup(paid);
    payments.settleCancellation.mockResolvedValue({
      refunded: true,
      refundId: 're_1',
    });
    await service.cancel('cust-1', 'order-1', undefined);
    expect(payments.settleCancellation).toHaveBeenCalledWith(paid);
    expect(tx.order.updateMany.mock.calls[0][0].data).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'REFUNDED',
    });
  });

  it('leaves the order untouched when the card refund fails', async () => {
    const { service, payments, tx } = setup({
      ...order,
      paymentProvider: 'stripe',
      paymentStatus: 'PAID',
      paymentIntentId: 'pi_1',
    });
    payments.settleCancellation.mockRejectedValue(new BadGatewayException());
    await expect(
      service.cancel('cust-1', 'order-1', undefined),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('applies the customer cancellation rules', () => {
    expect(
      canCustomerCancel({ status: 'PENDING', paymentStatus: 'PAID' }),
    ).toBe(true);
    expect(
      canCustomerCancel({ status: 'PROCESSING', paymentStatus: 'PENDING' }),
    ).toBe(true);
    expect(
      canCustomerCancel({ status: 'PROCESSING', paymentStatus: 'PAID' }),
    ).toBe(false);
    expect(
      canCustomerCancel({ status: 'SHIPPED', paymentStatus: 'PENDING' }),
    ).toBe(false);
  });

  describe('pay', () => {
    it('returns Payment Sheet parameters for an own order', async () => {
      const { service, payments } = setup();
      await expect(service.pay('cust-1', 'order-1')).resolves.toEqual({
        payment: { provider: 'stripe', clientSecret: 'pi_1_secret' },
      });
      expect(payments.startPayment).toHaveBeenCalledWith('order-1');
    });

    it("refuses someone else's order as not found", async () => {
      const { service, prisma, payments } = setup();
      prisma.order.findFirst.mockResolvedValue(null);
      await expect(service.pay('cust-2', 'order-1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(payments.startPayment).not.toHaveBeenCalled();
    });

    it('answers 409 for offline orders', async () => {
      const { service, payments } = setup();
      payments.startPayment.mockResolvedValue(null);
      await expect(service.pay('cust-1', 'order-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('guest orders', () => {
    const guestOrder = {
      ...order,
      customerId: null,
      guestAccessTokenHash: sha256(GUEST_TOKEN),
    };

    it('opens the order with its access token, without leaking the hash', async () => {
      const { service } = setup(guestOrder);
      const result = await service.getForGuest('order-1', GUEST_TOKEN);
      expect(result.id).toBe('order-1');
      expect(result).not.toHaveProperty('guestAccessTokenHash');
    });

    it.each([
      ['a wrong token', 'not-the-token'],
      ['no token', undefined],
    ])('answers 404 for %s', async (_label, token) => {
      const { service } = setup(guestOrder);
      await expect(
        service.getForGuest('order-1', token),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('never opens an account order with a token', async () => {
      const { service } = setup(order);
      await expect(
        service.getForGuest('order-1', GUEST_TOKEN),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it("refuses another guest order's token", async () => {
      const { service } = setup({
        ...guestOrder,
        guestAccessTokenHash: sha256('token-of-order-2'),
      });
      await expect(
        service.cancelForGuest('order-1', GUEST_TOKEN, undefined),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('cancels under the same rules and sends no app notification', async () => {
      const { service, notifier, tx } = setup(guestOrder);
      tx.order.findUniqueOrThrow.mockResolvedValue({
        ...guestOrder,
        status: 'CANCELLED',
      });
      const result = await service.cancelForGuest(
        'order-1',
        GUEST_TOKEN,
        undefined,
      );
      expect(result.status).toBe('cancelled');
      expect(tx.order.updateMany.mock.calls[0][0].where).toMatchObject({
        id: 'order-1',
      });
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('starts a payment for a guest with the right token only', async () => {
      const { service, payments } = setup(guestOrder);
      await expect(
        service.payForGuest('order-1', 'wrong'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(payments.startPayment).not.toHaveBeenCalled();
      await service.payForGuest('order-1', GUEST_TOKEN);
      expect(payments.startPayment).toHaveBeenCalledWith('order-1');
    });
  });
});
