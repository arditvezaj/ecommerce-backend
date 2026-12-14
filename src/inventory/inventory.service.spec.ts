import { BadRequestException } from '@nestjs/common';
import { InventoryService } from './inventory.service';

describe('InventoryService', () => {
  it('rejects stock adjustments that would go below zero without override', async () => {
    const tx = {
      productVariant: { findUniqueOrThrow: jest.fn() },
      inventoryItem: {
        findFirst: jest.fn().mockResolvedValue({ id: 'item-1', quantity: 3 }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: any) => callback(tx)),
    };
    const service = new InventoryService(
      prisma as any,
      {} as any,
      { hasPermission: jest.fn().mockReturnValue(false) } as any,
    );

    await expect(
      service.adjust(
        {
          productId: 'product-1',
          warehouseId: 'warehouse-1',
          quantityDelta: -4,
        },
        {
          id: 'user-1',
          email: 'worker@example.test',
          roleId: 'role-1',
          roleName: 'Worker',
          permissions: {},
        },
        {},
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
