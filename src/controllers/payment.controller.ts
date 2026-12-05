import type { RequestHandler } from "express";

import { isSignatureError, verifyWebhookEvent } from "../config/stripe.js";
import { cancelCheckout, getCheckoutStatus, handleStripeEvent, startCheckout } from "../services/payment.service.js";
import { AppError } from "../utils/app-error.js";
import { parseCreateBooking } from "../validators/booking.js";

/** Creates a pending booking + Stripe Checkout Session; the client redirects to `url`. */
export const postCheckout: RequestHandler = async (req, res) => {
  const data = await startCheckout(parseCreateBooking(req.body), req.user!);
  res.status(201).json({ success: true, message: "Redirecting to secure checkout", data });
};

export const getSessionStatus: RequestHandler = async (req, res) => {
  const data = await getCheckoutStatus(String(req.params.sessionId), req.user!);
  res.json({ success: true, data });
};

export const postCancelCheckout: RequestHandler = async (req, res) => {
  const data = await cancelCheckout(String(req.params.bookingId), req.user!);
  res.json({ success: true, message: "Checkout cancelled", data });
};

/**
 * Stripe webhook. Mounted with express.raw() so the signature can be checked against the
 * exact bytes Stripe sent. 400 for bad signatures (Stripe won't retry); 5xx for processing
 * errors (Stripe retries, which is safe because every handler is idempotent).
 */
export const stripeWebhook: RequestHandler = async (req, res) => {
  const signature = req.headers["stripe-signature"];
  if (typeof signature !== "string") throw new AppError(400, "Missing Stripe-Signature header");
  if (!Buffer.isBuffer(req.body)) throw new AppError(400, "Webhook body must be raw JSON");

  let event;
  try {
    event = verifyWebhookEvent(req.body, signature);
  } catch (error) {
    if (isSignatureError(error)) throw new AppError(400, "Invalid Stripe signature");
    throw error;
  }

  const result = await handleStripeEvent(event);
  res.json({ success: true, data: { received: true, eventId: event.id, type: event.type, result } });
};
