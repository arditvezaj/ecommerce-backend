import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { StockAdjustmentDto } from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

const worker = {
  id: 'user-1',
  email: 'worker@ag-market.com',
  roleId: 'role-1',
  roleName: 'Worker',
  permissions: {},
};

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
        worker,
        {},
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('records incoming shipments as restocks and returns a dashboard movement', async () => {
    const movement = {
      id: 'mov-1',
      inventoryItemId: 'item-1',
      productId: 'product-1',
      variantId: null,
      warehouseId: 'warehouse-1',
      type: 'RESTOCK',
      quantity: 5,
      quantityBefore: 3,
      quantityAfter: 8,
      reason: 'incoming-shipment',
      note: 'PO-77',
      actorId: 'user-1',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    };
    const tx = {
      inventoryItem: {
        findFirst: jest.fn().mockResolvedValue({ id: 'item-1', quantity: 3 }),
        update: jest.fn().mockResolvedValue({
          id: 'item-1',
          quantity: 8,
          productId: 'product-1',
          product: { name: 'Hoodie', sku: 'H-1', lowStockThreshold: 5 },
          warehouse: { name: 'Main', code: 'MAIN' },
        }),
        aggregate: jest.fn().mockResolvedValue({ _sum: { quantity: 8 } }),
      },
      stockMovement: { create: jest.fn().mockResolvedValue(movement) },
      productVariant: { count: jest.fn().mockResolvedValue(0) },
      product: { update: jest.fn(), updateMany: jest.fn() },
    };
    const service = new InventoryService(
      { $transaction: jest.fn((callback: any) => callback(tx)) } as any,
      { write: jest.fn() } as any,
      { hasPermission: jest.fn().mockReturnValue(false) } as any,
    );

    const result = await service.adjust(
      {
        productId: 'product-1',
        warehouseId: 'warehouse-1',
        quantityDelta: 5,
        reason: 'incoming-shipment',
        note: 'PO-77',
      },
      worker,
      {},
    );

    expect(tx.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: 'RESTOCK', note: 'PO-77' }),
    });
    expect(result).toMatchObject({
      id: 'mov-1',
      type: 'incoming',
      quantity: 5,
      reason: 'incoming-shipment',
      note: 'PO-77',
      actorUserId: 'user-1',
      happenedAt: movement.createdAt,
      item: { currentStock: 8, productName: 'Hoodie', warehouseName: 'Main' },
    });
  });

  it('presents inventory items in the dashboard shape', () => {
    const service = new InventoryService({} as any, {} as any, {} as any);
    expect(
      service.presentItem({
        id: 'item-1',
        productId: null,
        variantId: 'v1',
        warehouseId: 'w1',
        quantity: 2,
        reserved: 1,
        incoming: 4,
        variant: {
          name: 'M',
          sku: 'H-1-M',
          productId: 'p1',
          product: { name: 'Hoodie', sku: 'H-1', lowStockThreshold: 5 },
        },
        warehouse: { name: 'Main', code: 'MAIN' },
      }),
    ).toMatchObject({
      productId: 'p1',
      productName: 'Hoodie',
      sku: 'H-1-M',
      variantName: 'M',
      warehouseName: 'Main',
      currentStock: 2,
      incomingStock: 4,
      outgoingStock: 1,
      lowStockThreshold: 5,
    });
  });

  it('filters low stock with a threshold query', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'item-1' }]),
      inventoryItem: { findMany: jest.fn(), count: jest.fn() },
      $transaction: jest.fn().mockResolvedValue([[], 0]),
    };
    const service = new InventoryService(prisma as any, {} as any, {} as any);
    await service.list({
      page: 1,
      pageSize: 20,
      sortDirection: 'desc',
      lowStockOnly: true,
    });
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(prisma.inventoryItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['item-1'] } }),
      }),
    );
  });

  it('accepts the dashboard `quantity` field for adjustments', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });
    const id = '6f1c2a7e-0d4b-4c38-9a0e-2f1b3c4d5e6f';
    const dto = (await pipe.transform(
      {
        productId: id,
        warehouseId: id,
        quantity: -2,
        reason: 'damage',
        actorUserId: 'ignored',
      },
      { type: 'body', metatype: StockAdjustmentDto },
    )) as StockAdjustmentDto;
    expect(dto).toMatchObject({ quantityDelta: -2, reason: 'damage' });
    expect(dto).not.toHaveProperty('actorUserId');
  });
});
