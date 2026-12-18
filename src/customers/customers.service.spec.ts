import { CustomersService } from './customers.service';

const customer = {
  id: 'customer-1',
  email: 'c@ag-market.com',
  name: 'Casey',
  phone: null,
  avatarUrl: null,
  status: 'ACTIVE',
  lastLoginAt: null,
  passwordHash: 'secret-hash',
  createdAt: new Date(),
  updatedAt: new Date(),
  _count: { orders: 2 },
};

describe('CustomersService', () => {
  it('lists customers with spend totals and without password hashes', async () => {
    const prisma = {
      customer: {
        findMany: jest.fn(),
        count: jest.fn(),
      },
      order: {
        groupBy: jest
          .fn()
          .mockResolvedValue([
            { customerId: 'customer-1', _sum: { grandTotal: 120.5 } },
          ]),
      },
      $transaction: jest.fn().mockResolvedValue([[customer], 1]),
    };
    const service = new CustomersService(prisma as any, {} as any);

    const result = await service.list({ page: 1, pageSize: 20 } as any);

    expect(result.data[0]).toMatchObject({
      accountStatus: 'active',
      registered: true,
      orderCount: 2,
      totalSpent: 120.5,
    });
    expect(result.data[0]).not.toHaveProperty('passwordHash');
  });

  it('revokes mobile sessions when a customer is suspended', async () => {
    const tx = {
      customer: {
        update: jest
          .fn()
          .mockResolvedValue({ ...customer, status: 'SUSPENDED' }),
      },
      customerRefreshToken: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    const prisma = {
      customer: {
        findUnique: jest.fn().mockResolvedValue({ id: 'customer-1' }),
      },
      $transaction: jest.fn((callback: any) => callback(tx)),
    };
    const audit = { write: jest.fn().mockResolvedValue({}) };
    const service = new CustomersService(prisma as any, audit as any);

    await expect(
      service.updateStatus('customer-1', { status: 'suspended' }, {}),
    ).resolves.toMatchObject({ status: 'suspended' });
    expect(tx.customerRefreshToken.updateMany).toHaveBeenCalledWith({
      where: { customerId: 'customer-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
