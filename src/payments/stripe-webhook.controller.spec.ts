import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import Stripe from 'stripe';
import { StripeGateway } from './stripe.gateway';
import { StripeWebhookController } from './stripe-webhook.controller';

const SECRET = 'whsec_test_secret';

const payload = JSON.stringify({
  id: 'evt_1',
  object: 'event',
  type: 'payment_intent.succeeded',
  data: { object: { id: 'pi_1', object: 'payment_intent' } },
});

const sign = (body: string, secret = SECRET) =>
  new Stripe('sk_test_x').webhooks.generateTestHeaderString({
    payload: body,
    secret,
  });

const setup = (
  env: Record<string, string> = { STRIPE_WEBHOOK_SECRET: SECRET },
) => {
  const gateway = new StripeGateway({ get: (key: string) => env[key] } as any);
  const payments = {
    handleEvent: jest
      .fn()
      .mockResolvedValue({ received: true, duplicate: false }),
  };
  const controller = new StripeWebhookController(gateway, payments as any);
  const request = (body: string) => ({ rawBody: Buffer.from(body) }) as any;
  return { controller, payments, request };
};

describe('StripeWebhookController', () => {
  it('applies an event with a valid signature', async () => {
    const { controller, payments, request } = setup();
    await expect(
      controller.webhook(request(payload), sign(payload)),
    ).resolves.toEqual({ received: true, duplicate: false });
    expect(payments.handleEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'evt_1',
        type: 'payment_intent.succeeded',
      }),
    );
  });

  it('rejects a signature made with another secret', async () => {
    const { controller, payments, request } = setup();
    await expect(
      controller.webhook(request(payload), sign(payload, 'whsec_other')),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(payments.handleEvent).not.toHaveBeenCalled();
  });

  it('rejects a body changed after signing', async () => {
    const { controller, payments, request } = setup();
    const tampered = payload.replace('pi_1', 'pi_2');
    await expect(
      controller.webhook(request(tampered), sign(payload)),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ errorKey: 'payment.webhookInvalid' }),
    });
    expect(payments.handleEvent).not.toHaveBeenCalled();
  });

  it('rejects a missing signature or body', async () => {
    const { controller, request } = setup();
    await expect(controller.webhook(request(payload))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      controller.webhook({} as any, sign(payload)),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('answers 503 while no webhook secret is configured', async () => {
    const { controller, request } = setup({});
    await expect(
      controller.webhook(request(payload), sign(payload)),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
