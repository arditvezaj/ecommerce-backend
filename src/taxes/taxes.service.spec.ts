import { ValidationPipe } from '@nestjs/common';
import { PaymentMethodsService } from '../payment-methods/payment-methods.service';
import { UpdateSettingsDto } from '../settings/dto/settings.dto';
import { CreateShippingMethodDto } from '../shipping-methods/dto/shipping-method.dto';
import { TaxesService } from './taxes.service';

const pipe = new ValidationPipe({
  whitelist: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});

describe('settings resources contract', () => {
  it('generates a unique tax code when the dashboard omits it', async () => {
    const create = jest.fn(({ data }: any) =>
      Promise.resolve({ id: 'tax-1', ...data }),
    );
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce({ id: 'existing' }) // base code taken
      .mockResolvedValue(null);
    const service = new TaxesService(
      { taxRule: { create, findUnique } } as any,
      { write: jest.fn() } as any,
    );

    const tax = await service.create(
      { name: 'VAT standard', region: 'HU', rate: 27 },
      {},
    );

    expect(tax.code).toMatch(/^VAT_STANDARD_HU_[0-9A-F]{4}$/);
    expect(tax).toMatchObject({ rate: 27, region: 'HU' });
  });

  it('accepts price as an alias of baseRate for shipping methods', async () => {
    const dto = await pipe.transform(
      { name: 'Express', price: 12.5, estimatedDays: '1-2 days' },
      { type: 'body', metatype: CreateShippingMethodDto },
    );
    expect(dto).toMatchObject({ baseRate: 12.5, estimatedDays: '1-2 days' });
  });

  it('accepts defaultCurrency as an alias of currency for settings', async () => {
    const dto = await pipe.transform(
      { defaultCurrency: 'EUR', defaultWarehouseId: '' },
      { type: 'body', metatype: UpdateSettingsDto },
    );
    expect(dto).toMatchObject({ currency: 'EUR', defaultWarehouseId: '' });
  });

  it('omits payment provider config from list responses', async () => {
    const row = {
      id: 'pay-1',
      name: 'Card',
      code: 'CARD',
      provider: 'stripe',
      config: { secretKey: 'sk_live_x' },
    };
    const prisma = {
      paymentMethod: {
        findUnique: jest.fn().mockResolvedValue(row),
        findMany: jest.fn(),
        count: jest.fn(),
      },
      $transaction: jest.fn().mockResolvedValue([[row], 1]),
    };
    const service = new PaymentMethodsService(prisma as any, {} as any);

    const list = await service.list({ page: 1, pageSize: 20 } as any);
    expect(list.data[0]).not.toHaveProperty('config');
    await expect(service.get('pay-1')).resolves.toHaveProperty('config');
  });
});
