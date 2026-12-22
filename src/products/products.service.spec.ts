import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { BulkProductStatusDto, CreateProductDto } from './dto/product.dto';
import { ProductsService } from './products.service';

describe('ProductsService', () => {
  const service = new ProductsService({} as any, {} as any);

  it('rejects discountPrice greater than or equal to basePrice', () => {
    expect(() =>
      service.validatePrices({ basePrice: 10, discountPrice: 10 }),
    ).toThrow(BadRequestException);
  });

  it('rejects costPrice above basePrice', () => {
    expect(() =>
      service.validatePrices({ basePrice: 10, costPrice: 11 }),
    ).toThrow(BadRequestException);
  });

  it('allows valid pricing and cleared discounts', () => {
    expect(() =>
      service.validatePrices({ basePrice: 10, discountPrice: 9, costPrice: 4 }),
    ).not.toThrow();
    expect(() =>
      service.validatePrices({ basePrice: 10, discountPrice: null }),
    ).not.toThrow();
  });

  it('validates partial price updates against stored prices', async () => {
    const prisma = {
      product: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'p1',
          basePrice: 50,
          discountPrice: null,
          costPrice: 20,
          trackInventory: true,
        }),
      },
      $transaction: jest.fn(),
    };
    const svc = new ProductsService(prisma as any, {} as any);
    await expect(
      svc.update('p1', { discountPrice: 60 }, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("maps 'out-of-stock' to an active, out-of-stock product", () => {
    expect(service.parseStatus('out-of-stock')).toEqual({
      status: 'ACTIVE',
      availability: 'OUT_OF_STOCK',
    });
    expect(service.parseStatus('draft')).toEqual({ status: 'DRAFT' });
    expect(service.parseAvailability('backorder')).toBe('AVAILABLE');
  });

  it('presents dashboard field names alongside stored ones', () => {
    const presented = service.present({
      id: 'p1',
      status: 'ACTIVE',
      availability: 'OUT_OF_STOCK',
      basePrice: '79.00',
      discountPrice: null,
      costPrice: '35.00',
      taxRate: '20.00',
      stock: 0,
      description: null,
      images: [{ id: 'i1', url: 'https://x.test/a.jpg', alt: null }],
      variants: [
        {
          id: 'v1',
          stock: 3,
          price: null,
          options: { size: 'M', color: 'Black' },
        },
      ],
    });
    expect(presented).toMatchObject({
      status: 'out-of-stock',
      availability: 'unavailable',
      basePrice: 79,
      costPrice: 35,
      taxRate: 20,
      stock: 0,
      stockQuantity: 0,
      description: '',
      shortDescription: '',
      images: [{ alt: '' }],
      variants: [{ size: 'M', color: 'Black', stockQuantity: 3, stock: 3 }],
    });
  });

  it('updates variants in place by SKU so carts and inventory survive an edit', async () => {
    const tx = {
      productVariant: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'v-m', sku: 'H-M' },
          { id: 'v-l', sku: 'H-L' },
        ]),
        deleteMany: jest.fn(),
        update: jest.fn(),
        create: jest.fn(),
      },
      product: {
        update: jest.fn().mockResolvedValue({ id: 'p1', status: 'ACTIVE' }),
      },
    };
    const prisma = {
      product: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'p1', basePrice: 10, trackInventory: true }),
      },
      $transaction: jest.fn((callback: any) => callback(tx)),
    };
    const svc = new ProductsService(prisma as any, { write: jest.fn() } as any);
    await svc.update(
      'p1',
      {
        variants: [
          { name: 'M', sku: ' H-M ', stock: 4 },
          { name: 'XL', sku: 'H-XL', stock: 1 },
        ],
      },
      {},
    );
    expect(tx.productVariant.update).toHaveBeenCalledTimes(1);
    expect(tx.productVariant.update.mock.calls[0][0]).toMatchObject({
      where: { id: 'v-m' },
      data: { stock: 4, price: null },
    });
    expect(tx.productVariant.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['v-l'] } },
    });
    expect(tx.productVariant.create.mock.calls[0][0].data).toMatchObject({
      productId: 'p1',
      sku: 'H-XL',
    });
    expect(tx.product.update.mock.calls[0][0].data.stock).toBe(5);
  });

  it('reports affected and skipped ids for bulk deletes', async () => {
    const tx = {
      orderItem: { updateMany: jest.fn() },
      review: { updateMany: jest.fn() },
      product: { deleteMany: jest.fn() },
    };
    const prisma = {
      product: { findMany: jest.fn().mockResolvedValue([{ id: 'a' }]) },
      $transaction: jest.fn((callback: any) => callback(tx)),
    };
    const svc = new ProductsService(
      prisma as any,
      {
        write: jest.fn(),
      } as any,
    );
    await expect(svc.bulkDelete(['a', 'b'], {})).resolves.toEqual({
      success: true,
      count: 1,
      affectedIds: ['a'],
      skippedIds: ['b'],
    });
    expect(tx.orderItem.updateMany).toHaveBeenCalledWith({
      where: { productId: { in: ['a'] } },
      data: { productId: null },
    });
    expect(tx.product.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['a'] } },
    });
  });

  describe('DTO aliases', () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });
    const id = '6f1c2a7e-0d4b-4c38-9a0e-2f1b3c4d5e6f';

    it('accepts stockQuantity, variant stockQuantity and empty relation ids', async () => {
      const dto = (await pipe.transform(
        {
          name: 'Hoodie',
          sku: 'H-1',
          basePrice: 10,
          stockQuantity: 4,
          categoryId: '',
          variants: [{ name: 'M', sku: 'H-1-M', stockQuantity: 2, size: 'M' }],
        },
        { type: 'body', metatype: CreateProductDto },
      )) as CreateProductDto;
      expect(dto.stock).toBe(4);
      expect(dto.categoryId).toBeNull();
      expect(dto.variants?.[0]).toMatchObject({ stock: 2, size: 'M' });
    });

    it('accepts productIds for bulk status', async () => {
      const dto = (await pipe.transform(
        { productIds: [id], status: 'out-of-stock' },
        { type: 'body', metatype: BulkProductStatusDto },
      )) as BulkProductStatusDto;
      expect(dto.ids).toEqual([id]);
    });
  });
});
