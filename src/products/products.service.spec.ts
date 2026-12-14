import { BadRequestException } from '@nestjs/common';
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

  it('allows valid pricing', () => {
    expect(() =>
      service.validatePrices({ basePrice: 10, discountPrice: 9, costPrice: 4 }),
    ).not.toThrow();
  });
});
