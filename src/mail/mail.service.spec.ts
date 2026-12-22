import { createTransport } from 'nodemailer';
import { MailService } from './mail.service';

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({
    sendMail: jest.fn().mockResolvedValue({ messageId: 'm1' }),
  })),
}));

describe('MailService', () => {
  it.each([
    ['465', '', true],
    ['587', '', false],
    ['465', 'false', false],
    ['587', 'true', true],
  ])(
    'port %s with SMTP_SECURE="%s" uses secure=%s',
    async (port, flag, secure) => {
      const env: Record<string, string> = {
        SMTP_HOST: 'smtp.test',
        SMTP_PORT: port,
        SMTP_SECURE: flag,
      };
      const service = new MailService({
        get: (key: string) => env[key],
      } as any);
      await service.send({ to: 'a@b.test', subject: 's', html: '', text: '' });
      expect(createTransport).toHaveBeenLastCalledWith(
        expect.objectContaining({ secure }),
      );
    },
  );
});
