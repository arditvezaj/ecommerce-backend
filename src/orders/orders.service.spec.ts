import { OrdersService } from './orders.service';

describe('OrdersService', () => {
  it('marks payment as refunded and appends a timeline event', async () => {
    const updatedOrder = {
      id: 'order-1',
      number: 'ORD-1',
      status: 'REFUNDED',
      paymentStatus: 'REFUNDED',
      fulfillmentStatus: 'UNFULFILLED',
      subtotal: 10,
      discountTotal: 0,
      taxTotal: 0,
      shippingTotal: 0,
      grandTotal: 10,
      items: [],
      timeline: [],
    };
    const tx = {
      order: { update: jest.fn().mockResolvedValue(updatedOrder) },
    };
    const prisma = {
      $transaction: jest.fn((callback: any) => callback(tx)),
    };
    const audit = { write: jest.fn().mockResolvedValue({}) };
    const service = new OrdersService(prisma as any, audit as any);

    await service.refund(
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
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'approve', module: 'orders' }),
      tx,
    );
  });
});
