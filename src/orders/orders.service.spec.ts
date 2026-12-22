import { BadGatewayException, ConflictException } from '@nestjs/common';
import { OrdersService } from './orders.service';

const baseOrder = (overrides: Record<string, unknown> = {}) => ({
  id: 'order-1',
  number: 'ORD-1',
  customerId: 'customer-1',
  status: 'PENDING',
  paymentStatus: 'PAID',
  fulfillmentStatus: 'UNFULFILLED',
  subtotal: 10,
  discountTotal: 0,
  taxTotal: 0,
  shippingTotal: 0,
  grandTotal: 10,
  shippingAddress: { name: 'Sam', line1: 'Main 1', city: 'Budapest' },
  billingAddress: {},
  internalNotes: null,
  customer: null,
  items: [
    {
      id: 'item-1',
      productId: 'product-1',
      variantId: null,
      name: 'Hoodie',
      sku: 'H-1',
      quantity: 2,
      unitPrice: 5,
      totalPrice: 10,
      taxRate: 20,
    },
  ],
  timeline: [],
  ...overrides,
});

const setup = (current: Record<string, unknown>) => {
  const tx = {
    coupon: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    emailJob: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    couponRedemption: {
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    $executeRaw: jest.fn().mockResolvedValue(0),
    shipment: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    order: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn(({ data }: any) =>
        Promise.resolve(
          baseOrder({
            status: data.status,
            paymentStatus: data.paymentStatus ?? 'PAID',
            internalNotes: data.internalNotes ?? null,
            timeline: [
              {
                id: 't-1',
                status: data.status,
                note: data.timeline.create.note,
                createdAt: new Date('2026-06-29T12:00:00.000Z'),
              },
            ],
          }),
        ),
      ),
    },
    product: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'product-1',
        name: 'Hoodie',
        trackInventory: true,
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ stock: 5 }),
      update: jest.fn().mockResolvedValue({}),
    },
    productVariant: { findUnique: jest.fn() },
    appSettings: { findUnique: jest.fn().mockResolvedValue(null) },
    warehouse: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const prisma = {
    order: { findUnique: jest.fn().mockResolvedValue(baseOrder(current)) },
    $transaction: jest.fn((callback: any) => callback(tx)),
  };
  const audit = { write: jest.fn().mockResolvedValue({}) };
  const notifier = { notify: jest.fn().mockResolvedValue({}) };
  const staff = { notify: jest.fn().mockResolvedValue(undefined) };
  const payments = {
    refundPaidOrder: jest.fn().mockResolvedValue(null),
    settleCancellation: jest.fn().mockResolvedValue({ refunded: false }),
  };
  const service = new OrdersService(
    prisma as any,
    audit as any,
    notifier as any,
    staff as any,
    payments as any,
  );
  return { service, tx, prisma, audit, notifier, staff, payments };
};

// Orders placed through storefront checkout carry this marker; only they
// took stock out, so only they are restocked on cancel/refund.
const reservedTimeline = [
  {
    id: 't-0',
    status: 'PENDING',
    note: 'Order placed from the mobile app.',
    metadata: { source: 'store', stockReserved: true },
    createdAt: new Date('2026-06-28T12:00:00.000Z'),
  },
];

describe('OrdersService', () => {
  it('refunds, restocks items, appends a timeline event and notifies the customer', async () => {
    const { service, tx, audit, notifier } = setup({
      status: 'DELIVERED',
      timeline: reservedTimeline,
    });

    const result = await service.refund(
      'order-1',
      { reason: 'Customer request' },
      'user-1',
      {},
    );

    expect(tx.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'REFUNDED',
          paymentStatus: 'REFUNDED',
          timeline: expect.objectContaining({
            create: expect.objectContaining({ status: 'REFUNDED' }),
          }),
        }),
      }),
    );
    expect(tx.product.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { stock: { increment: 2 } } }),
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'approve', module: 'orders' }),
      tx,
    );
    expect(notifier.notify).toHaveBeenCalledWith(
      'customer-1',
      expect.objectContaining({ module: 'orders', targetId: 'order-1' }),
    );
    expect(result).toMatchObject({
      orderNumber: 'ORD-1',
      total: 10,
      status: 'refunded',
      customer: { id: '', name: 'Sam', email: '' },
      items: [{ productName: 'Hoodie', taxRate: 20, unitPrice: 5 }],
      timeline: [{ label: 'Refunded', description: 'Customer request' }],
    });
  });

  it('restocks on cancel and stores internal notes from the dashboard alias', async () => {
    const { service, tx } = setup({
      status: 'PROCESSING',
      timeline: reservedTimeline,
    });

    await service.cancel(
      'order-1',
      { reason: 'Out of stock', internalNotes: 'Called customer' },
      'user-1',
      {},
    );

    expect(tx.product.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'CANCELLED',
          internalNotes: 'Called customer',
        }),
      }),
    );
  });

  it('does not restock orders that never took stock out (manual or seeded)', async () => {
    const { service, tx } = setup({ status: 'PROCESSING' });

    await service.cancel('order-1', { reason: 'Duplicate' }, 'user-1', {});

    expect(tx.product.updateMany).not.toHaveBeenCalled();
    expect(tx.order.update).toHaveBeenCalled();
  });

  it('does not restock when someone else changed the order first', async () => {
    const { service, tx } = setup({
      status: 'PROCESSING',
      timeline: reservedTimeline,
    });
    tx.order.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.cancel('order-1', {}, 'user-1', {}),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.refund('order-1', {}, 'user-1', {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'order-1', status: 'PROCESSING' },
      data: { status: 'CANCELLED' },
    });
    expect(tx.product.updateMany).not.toHaveBeenCalled();
    expect(tx.order.update).not.toHaveBeenCalled();
  });

  it('releases the coupon on cancel, only for orders placed at checkout', async () => {
    const placed = setup({ couponCode: 'SAVE', timeline: reservedTimeline });
    await placed.service.cancel('order-1', {}, 'user-1', {});
    expect(placed.tx.coupon.updateMany).toHaveBeenCalledTimes(1);

    const manual = setup({ couponCode: 'SAVE' });
    await manual.service.cancel('order-1', {}, 'user-1', {});
    expect(manual.tx.coupon.updateMany).not.toHaveBeenCalled();
  });

  it('keeps a product unavailable when its stock comes back', async () => {
    const { service, tx } = setup({ timeline: reservedTimeline });
    tx.product.findUnique.mockResolvedValue({
      id: 'product-1',
      name: 'Hoodie',
      trackInventory: true,
      availability: 'UNAVAILABLE',
    });
    await service.cancel('order-1', {}, 'user-1', {});
    expect(tx.product.updateMany).toHaveBeenCalled();
    expect(tx.product.update).not.toHaveBeenCalled();
  });

  it('does not restock when only advancing fulfilment', async () => {
    const { service, tx } = setup({ status: 'PENDING' });

    await service.updateStatus('order-1', { status: 'shipped' }, 'user-1', {});

    expect(tx.product.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ['CANCELLED', 'processing'],
    ['REFUNDED', 'cancelled'],
    ['DELIVERED', 'cancelled'],
    ['CANCELLED', 'cancelled'],
  ])('rejects moving a %s order to %s', async (from, to) => {
    const { service, tx } = setup({ status: from });

    await expect(
      service.updateStatus('order-1', { status: to }, 'user-1', {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.order.update).not.toHaveBeenCalled();
  });

  it('rejects refunding an already refunded order', async () => {
    const { service } = setup({ status: 'REFUNDED' });

    await expect(
      service.refund('order-1', {}, 'user-1', {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('records a refund request and alerts the approvers', async () => {
    const { service, tx, staff } = setup({ status: 'SHIPPED' });

    const order = await service.requestRefund(
      'order-1',
      { reason: ' Item arrived damaged ' },
      'worker-1',
      {},
    );

    expect(tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ refundRequestedAt: null }),
        data: expect.objectContaining({
          refundRequestReason: 'Item arrived damaged',
          refundRequestedById: 'worker-1',
        }),
      }),
    );
    expect(order.timeline[0].note).toBe(
      'Refund requested: Item arrived damaged',
    );
    expect(staff.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        audience: { module: 'orders', action: 'approve' },
      }),
    );
  });

  it('rejects a second refund request on the same order', async () => {
    const { service, tx, staff } = setup({ status: 'PROCESSING' });
    tx.order.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.requestRefund('order-1', { reason: 'again' }, 'worker-1', {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(staff.notify).not.toHaveBeenCalled();
  });

  it('rejects refund requests on cancelled orders', async () => {
    const { service } = setup({ status: 'CANCELLED' });

    await expect(
      service.requestRefund('order-1', { reason: 'late' }, 'worker-1', {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('clears an open refund request when the refund is issued', async () => {
    const { service, tx } = setup({ status: 'DELIVERED' });

    await service.refund('order-1', {}, 'manager-1', {});

    expect(tx.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          refundRequestedAt: null,
          refundRequestReason: null,
        }),
      }),
    );
  });

  describe('card payments (Stripe)', () => {
    const stripePaid = {
      paymentProvider: 'stripe',
      paymentIntentId: 'pi_1',
      paymentStatus: 'PAID',
    };

    it('refunds the card before marking the order refunded', async () => {
      const { service, tx, payments } = setup(stripePaid);
      payments.refundPaidOrder.mockResolvedValue({ refundId: 're_1' });
      await service.refund('order-1', { reason: 'Damaged' }, 'manager-1', {});
      expect(payments.refundPaidOrder).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'order-1', paymentIntentId: 'pi_1' }),
      );
      const data = tx.order.update.mock.calls[0][0].data;
      expect(data.paymentStatus).toBe('REFUNDED');
      expect(data.timeline.create.metadata).toMatchObject({
        provider: 'stripe',
        refundId: 're_1',
      });
    });

    it('changes nothing when Stripe refuses the refund', async () => {
      const { service, prisma, payments } = setup(stripePaid);
      payments.refundPaidOrder.mockRejectedValue(new BadGatewayException());
      await expect(
        service.refund('order-1', {}, 'manager-1', {}),
      ).rejects.toBeInstanceOf(BadGatewayException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('refunds the card when staff cancel a paid online order', async () => {
      const { service, tx, payments } = setup(stripePaid);
      payments.settleCancellation.mockResolvedValue({
        refunded: true,
        refundId: 're_2',
      });
      await service.cancel(
        'order-1',
        { reason: 'Out of stock' },
        'worker-1',
        {},
      );
      expect(payments.settleCancellation).toHaveBeenCalled();
      expect(tx.order.update.mock.calls[0][0].data).toMatchObject({
        status: 'CANCELLED',
        paymentStatus: 'REFUNDED',
      });
    });

    it('does not touch payments for other status changes', async () => {
      const { service, payments } = setup({ paymentProvider: 'stripe' });
      await service.updateStatus(
        'order-1',
        { status: 'processing' },
        'worker-1',
        {},
      );
      expect(payments.settleCancellation).not.toHaveBeenCalled();
    });
  });
});
