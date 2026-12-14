import { ValidationPipe } from '@nestjs/common';
import { BulkIdsDto } from '../dto/bulk-ids.dto';

describe('Alias decorator', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  });
  const run = (body: unknown) =>
    pipe.transform(body, { type: 'body', metatype: BulkIdsDto });
  const id = '6f1c2a7e-0d4b-4c38-9a0e-2f1b3c4d5e6f';

  it('accepts the canonical field', async () => {
    await expect(run({ ids: [id] })).resolves.toEqual({ ids: [id] });
  });

  it('accepts an alias and strips it from the result', async () => {
    const result = await run({ productIds: [id] });
    expect(result).toEqual({ ids: [id] });
    expect(result).not.toHaveProperty('productIds');
  });

  it('still validates the aliased value', async () => {
    await expect(run({ dealIds: ['not-a-uuid'] })).rejects.toBeDefined();
    await expect(run({})).rejects.toBeDefined();
  });
});
