import { PushService } from './push.service';

describe('PushService', () => {
  it('never rejects, even when the device lookup fails', async () => {
    const prisma = {
      devicePushToken: {
        findMany: jest.fn().mockRejectedValue(new Error('db down')),
      },
    };
    const service = new PushService(
      prisma as any,
      { get: () => 'true' } as any,
    );
    await expect(
      service.sendToCustomer('c1', { title: 't', body: 'b' }),
    ).resolves.toBeUndefined();
  });
});
