import Stripe from "stripe";

import { AppError } from "../utils/app-error.js";
import { env } from "./env.js";

export type CheckoutSession = Stripe.Checkout.Session;
export type StripeEvent = Stripe.Event;

/**
 * The few Stripe operations the app uses, behind an interface so tests can
 * substitute a fake (no network, no keys). Webhook verification stays real.
 */
export interface PaymentGateway {
  createCheckoutSession(params: Stripe.Checkout.SessionCreateParams): Promise<Pick<CheckoutSession, "id" | "url">>;
  retrieveCheckoutSession(id: string): Promise<CheckoutSession>;
  expireCheckoutSession(id: string): Promise<void>;
  refundPaymentIntent(paymentIntentId: string): Promise<void>;
}

let gateway: PaymentGateway | null = null;

function stripeGateway(secretKey: string): PaymentGateway {
  const stripe = new Stripe(secretKey);
  return {
    createCheckoutSession: (params) => stripe.checkout.sessions.create(params),
    retrieveCheckoutSession: (id) => stripe.checkout.sessions.retrieve(id),
    expireCheckoutSession: async (id) => {
      await stripe.checkout.sessions.expire(id);
    },
    refundPaymentIntent: async (paymentIntentId) => {
      await stripe.refunds.create({ payment_intent: paymentIntentId });
    },
  };
}

export function getPaymentGateway(): PaymentGateway {
  if (gateway) return gateway;
  if (!env.stripeSecretKey) throw new AppError(503, "Payments are not configured on this server");
  gateway = stripeGateway(env.stripeSecretKey);
  return gateway;
}

/** Tests only. */
export function setPaymentGateway(fake: PaymentGateway | null) {
  gateway = fake;
}

/**
 * Verifies the Stripe-Signature header against the raw request body.
 * Throws Stripe's StripeSignatureVerificationError on any mismatch.
 */
export function verifyWebhookEvent(rawBody: Buffer | string, signature: string): StripeEvent {
  if (!env.stripeWebhookSecret) throw new AppError(503, "Stripe webhook secret is not configured");
  return Stripe.webhooks.constructEvent(rawBody, signature, env.stripeWebhookSecret);
}

export const isSignatureError = (error: unknown) =>
  error instanceof Stripe.errors.StripeSignatureVerificationError ||
  (error as { type?: string } | null)?.type === "StripeSignatureVerificationError";
