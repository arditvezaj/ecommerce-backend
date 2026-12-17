import { ConflictException, NotFoundException } from '@nestjs/common';
import { applyStockDelta } from '../../inventory/stock-ledger';
import { canCustomerCancel } from '../common/store-presenters';
import { StoreOrdersService } from './store-orders.service';

jest.mock('../../inventory/stock-ledger', () => ({
  applyStockDelta: jest.fn().mockResolvedValue(null),
}));

const order = {
  id: 'order-1',
  number: 'ORD-1',
  customerId: 'cust-1',
  status: 'PENDING',
  paymentStatus: 'PENDING',
  fulfillmentStatus: 'UNFULFILLED',
  couponCode: 'SAVE',
  subtotal: 10,
  grandTotal: 10,
  items: [{ id: 'i1', productId: 'p1', variantId: null, quantity: 3 }],
  timeline: [{ status: 'PENDING', metadata: { stockReserved: true } }],
};

const setup = () => {
  const tx = {
    order: {
      findFirst: jest.fn().mockResolvedValue(order),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest
        .fn()
        .mockResolvedValue({ ...order, status: 'CANCELLED' }),
    },
    coupon: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    orderTimelineEvent: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    order: { findFirst: jest.fn() },
    $transaction: jest.fn((callback: any) => callback(tx)),
  };
  const notifier = { notify: jest.fn().mockResolvedValue({}) };
  const store = {
    methodNames: jest
      .fn()
      .mockResolvedValue({ shipping: new Map(), payment: new Map() }),
  };
  const service = new StoreOrdersService(
    prisma as any,
    { write: jest.fn() } as any,
    notifier as any,
    store as any,
  );
  return { service, prisma, tx, notifier };
};

describe('StoreOrdersService', () => {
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
    const { service, tx } = setup();
    tx.order.findFirst.mockResolvedValue({ ...order, timeline: [] });
    jest.mocked(applyStockDelta).mockClear();
    await service.cancel('cust-1', 'order-1', undefined);
    expect(applyStockDelta).not.toHaveBeenCalled();
    expect(tx.coupon.updateMany).not.toHaveBeenCalled();
  });

  it('refuses to cancel once the order has progressed', async () => {
    const { service, tx } = setup();
    tx.order.updateMany.mockResolvedValue({ count: 0 });
    jest.mocked(applyStockDelta).mockClear();
    await expect(
      service.cancel('cust-1', 'order-1', undefined),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(applyStockDelta).not.toHaveBeenCalled();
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
});
