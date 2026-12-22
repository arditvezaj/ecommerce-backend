import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

export type StripeEvent = Stripe.Event;
export type StripePaymentIntent = Stripe.PaymentIntent;
export type StripeRefund = Stripe.Refund;

/** Minor units (cents) of an amount in a two-decimal currency such as EUR. */
export const toMinorUnits = (amount: number) => Math.round(amount * 100);

export interface CreateIntentInput {
  /** Minor units (cents). */
  amount: number;
  /** ISO code, any case. */
  currency: string;
  orderId: string;
  orderNumber: string;
  email: string;
  /** Stripe Customer, for saved cards in the Payment Sheet. */
  customer?: string;
}

/**
 * Thin wrapper around the Stripe SDK. Online payment is enabled only when
 * both STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY are set; webhooks also
 * need STRIPE_WEBHOOK_SECRET.
 */
@Injectable()
export class StripeGateway {
  private client?: Stripe;

  constructor(private readonly config: ConfigService) {}

  get enabled() {
    return Boolean(this.secretKey && this.publishableKey);
  }

  get publishableKey() {
    return this.config.get<string>('STRIPE_PUBLISHABLE_KEY') || '';
  }

  private get secretKey() {
    return this.config.get<string>('STRIPE_SECRET_KEY') || '';
  }

  private get webhookSecret() {
    return this.config.get<string>('STRIPE_WEBHOOK_SECRET') || '';
  }

  get webhookConfigured() {
    return Boolean(this.webhookSecret);
  }

  createPaymentIntent(
    input: CreateIntentInput,
    idempotencyKey: string,
  ): Promise<Stripe.PaymentIntent> {
    return this.stripe().paymentIntents.create(
      {
        amount: input.amount,
        currency: input.currency.toLowerCase(),
        customer: input.customer,
        receipt_email: input.email,
        description: `Order ${input.orderNumber}`,
        // Cards, Apple Pay and Google Pay in the Payment Sheet, as enabled in
        // the Stripe dashboard.
        automatic_payment_methods: { enabled: true },
        metadata: { orderId: input.orderId, orderNumber: input.orderNumber },
      },
      { idempotencyKey },
    );
  }

  retrievePaymentIntent(id: string): Promise<Stripe.PaymentIntent> {
    return this.stripe().paymentIntents.retrieve(id);
  }

  cancelPaymentIntent(id: string): Promise<Stripe.PaymentIntent> {
    return this.stripe().paymentIntents.cancel(id);
  }

  /**
   * Refunds a PaymentIntent: `amount` in cents, or everything that is left.
   * The key makes a retried call return the same refund; the metadata tells
   * our own refunds from ones made in the Stripe dashboard.
   */
  refund(
    paymentIntentId: string,
    idempotencyKey: string,
    amount?: number,
  ): Promise<Stripe.Refund> {
    return this.stripe().refunds.create(
      {
        payment_intent: paymentIntentId,
        amount,
        metadata: { source: 'api' },
      },
      { idempotencyKey },
    );
  }

  createCustomer(
    input: { email: string; name: string; customerId: string },
    idempotencyKey: string,
  ): Promise<Stripe.Customer> {
    return this.stripe().customers.create(
      {
        email: input.email,
        name: input.name,
        metadata: { customerId: input.customerId },
      },
      { idempotencyKey },
    );
  }

  /** Short-lived key that lets the Payment Sheet list and save the customer's cards. */
  createEphemeralKey(stripeCustomerId: string): Promise<Stripe.EphemeralKey> {
    return this.stripe().ephemeralKeys.create(
      { customer: stripeCustomerId },
      { apiVersion: Stripe.API_VERSION },
    );
  }

  /** Verifies the Stripe-Signature header against the raw body; throws if it doesn't match. */
  constructEvent(payload: Buffer | string, signature: string): StripeEvent {
    return this.stripe().webhooks.constructEvent(
      payload,
      signature,
      this.webhookSecret,
    );
  }

  private stripe(): Stripe {
    if (!this.client) {
      // Webhook verification works without a secret key (signature only).
      this.client = new Stripe(this.secretKey || 'sk_unconfigured', {
        maxNetworkRetries: 2,
        timeout: 20_000,
      });
    }
    return this.client;
  }
}
