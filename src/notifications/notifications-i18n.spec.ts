import { Prisma } from '@prisma/client';
import { runWithLocale } from '../common/i18n/request-locale';
import { DevicesService } from '../store/devices/devices.service';
import { NotificationsService } from './notifications.service';

const systemRow = {
  id: 'n1',
  title: 'Refund request',
  body: 'Order ORD-9: Damaged',
  messageKey: 'refundRequest',
  messageParams: { number: 'ORD-9', reason: 'Damaged' },
  module: 'orders',
  targetId: 'o1',
  userId: null,
  customerId: null,
  status: 'UNREAD',
  readAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('NotificationsService languages', () => {
  const audit = { write: jest.fn() };

  it("lists system notifications in the reader's language", () => {
    const service = new NotificationsService({} as any, audit as any);
    const shown = runWithLocale('de', () => service.present(systemRow as any));
    expect(shown).toMatchObject({
      title: 'Erstattungsanfrage',
      body: 'Bestellung ORD-9: Damaged',
      message: 'Bestellung ORD-9: Damaged',
    });
    expect(shown).not.toHaveProperty('messageKey');
  });

  it('keeps staff edits as typed by dropping the system message', async () => {
    const prisma = {
      notification: {
        findFirst: jest.fn().mockResolvedValue(systemRow),
        update: jest.fn().mockResolvedValue({
          ...systemRow,
          title: 'Bitte prüfen',
          messageKey: null,
          messageParams: null,
        }),
      },
    };
    const service = new NotificationsService(prisma as any, audit as any);
    const shown = await runWithLocale('sq', () =>
      service.update('n1', { title: 'Bitte prüfen' } as any, {} as any),
    );
    expect(prisma.notification.update).toHaveBeenCalledWith({
      where: { id: 'n1' },
      data: expect.objectContaining({
        title: 'Bitte prüfen',
        messageKey: null,
        messageParams: Prisma.DbNull,
      }),
    });
    expect(shown.title).toBe('Bitte prüfen');
  });
});

describe('DevicesService languages', () => {
  const token = 'ExpoPushToken[abc]';
  const setup = () => {
    const prisma = {
      devicePushToken: {
        upsert: jest
          .fn()
          .mockResolvedValue({ id: 'd1', token, platform: 'ios' }),
      },
    };
    const push = { isValidToken: () => true };
    return { prisma, service: new DevicesService(prisma as any, push as any) };
  };

  it('saves the app language the device registers with', async () => {
    const { prisma, service } = setup();
    await runWithLocale('sr', () =>
      service.register('c1', { token, platform: 'ios' }),
    );
    expect(prisma.devicePushToken.upsert).toHaveBeenCalledWith({
      where: { token },
      create: { token, platform: 'ios', customerId: 'c1', locale: 'sr' },
      update: { customerId: 'c1', platform: 'ios', locale: 'sr' },
    });
  });

  it('keeps the saved language when the request names none', async () => {
    const { prisma, service } = setup();
    await runWithLocale(null, () =>
      service.register('c1', { token, platform: 'ios' }),
    );
    expect(prisma.devicePushToken.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: { customerId: 'c1', platform: 'ios' },
      }),
    );
  });
});
