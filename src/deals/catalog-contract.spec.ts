import { ValidationPipe } from '@nestjs/common';
import { DealQueryDto } from './dto/deal.dto';
import { DealsService } from './deals.service';
import { CreateReviewDto } from '../reviews/dto/review.dto';
import { ReviewsService } from '../reviews/reviews.service';

const pipe = new ValidationPipe({
  whitelist: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});

describe('catalog contract mappings', () => {
  it("stores 'fixed' deals as FIXED_AMOUNT and presents them as 'fixed'", async () => {
    const prisma = {
      coupon: {
        create: jest.fn().mockResolvedValue({
          id: 'd1',
          code: 'TEN',
          name: 'Ten off',
          description: null,
          type: 'FIXED_AMOUNT',
          value: '10.00',
          minimumOrderValue: '50.00',
        }),
      },
    };
    const service = new DealsService(
      prisma as any,
      { write: jest.fn() } as any,
    );
    await expect(
      service.create(
        {
          code: 'ten',
          name: 'Ten off',
          type: 'fixed',
          value: 10,
          minimumOrderValue: 50,
        },
        {},
      ),
    ).resolves.toMatchObject({
      type: 'fixed',
      value: 10,
      minimumOrderValue: 50,
      description: '',
    });
    expect(prisma.coupon.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'FIXED_AMOUNT',
        minimumOrderValue: 50,
      }),
    });
  });

  it('validates deal updates against the stored type and dates', async () => {
    const prisma = {
      coupon: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'd1',
          type: 'PERCENTAGE',
          value: 10,
          startsAt: new Date('2026-12-10T00:00:00.000Z'),
          endsAt: null,
        }),
        update: jest.fn(),
      },
    };
    const service = new DealsService(
      prisma as any,
      { write: jest.fn() } as any,
    );
    await expect(service.update('d1', { value: 150 }, {})).rejects.toThrow(
      'Percentage deals cannot exceed 100%.',
    );
    await expect(
      service.update('d1', { endsAt: '2026-12-01T00:00:00.000Z' }, {}),
    ).rejects.toThrow('endsAt must be after startsAt.');
    expect(prisma.coupon.update).not.toHaveBeenCalled();
  });

  it("parses the dashboard's active/inactive deal filter", async () => {
    const parse = (active: unknown) =>
      pipe.transform({ active }, { type: 'query', metatype: DealQueryDto });
    await expect(parse('active')).resolves.toMatchObject({ active: true });
    await expect(parse('inactive')).resolves.toMatchObject({ active: false });
    await expect(parse('false')).resolves.toMatchObject({ active: false });
    await expect(parse('maybe')).rejects.toBeDefined();
  });

  it('accepts authorName/comment for reviews and presents both names', async () => {
    const dto = (await pipe.transform(
      { authorName: 'Sam', comment: 'Great', rating: 5, productId: '' },
      { type: 'body', metatype: CreateReviewDto },
    )) as CreateReviewDto;
    expect(dto).toMatchObject({ customerName: 'Sam', content: 'Great' });
    expect(dto.productId).toBeUndefined();

    const service = new ReviewsService({} as any, {} as any);
    expect(
      service.present({
        customerName: 'Sam',
        content: 'Great',
        status: 'PENDING',
        title: null,
        product: { name: 'Hoodie' },
      }),
    ).toMatchObject({
      authorName: 'Sam',
      comment: 'Great',
      productName: 'Hoodie',
      status: 'pending',
      title: '',
    });
  });
});
