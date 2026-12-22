import { PushService } from './push.service';

const text = { key: 'orderShipped' as const, params: { number: 'ORD-1' } };

describe('PushService', () => {
  afterEach(() => jest.restoreAllMocks());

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
      service.sendToCustomer('c1', { text }),
    ).resolves.toBeUndefined();
  });

  it("writes each device's push in that device's language", async () => {
    const prisma = {
      devicePushToken: {
        findMany: jest.fn().mockResolvedValue([
          { token: 'ExpoPushToken[de]', locale: 'de' },
          { token: 'ExpoPushToken[sr]', locale: 'sr' },
          // Registered before languages were saved: the store default.
          { token: 'ExpoPushToken[old]', locale: null },
        ]),
        deleteMany: jest.fn(),
      },
      appSettings: {
        findUnique: jest.fn().mockResolvedValue({ defaultLocale: 'sq' }),
      },
    };
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [] }),
    } as unknown as Response);
    const service = new PushService(
      prisma as any,
      {
        get: (name: string) => (name === 'EXPO_PUSH_ENABLED' ? 'true' : ''),
      } as any,
    );

    await service.sendToCustomer('c1', { text, data: { orderId: 'o1' } });

    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Array<
      Record<string, unknown>
    >;
    expect(sent).toEqual([
      expect.objectContaining({
        to: 'ExpoPushToken[de]',
        title: 'Bestellung versandt',
        body: 'Deine Bestellung ORD-1 ist unterwegs.',
        data: { orderId: 'o1' },
      }),
      expect.objectContaining({
        to: 'ExpoPushToken[sr]',
        title: 'Porudžbina poslata',
        body: 'Tvoja porudžbina ORD-1 je na putu.',
      }),
      expect.objectContaining({
        to: 'ExpoPushToken[old]',
        title: 'Porosia u nis',
        body: 'Porosia jote ORD-1 është në rrugë.',
      }),
    ]);
  });
});
