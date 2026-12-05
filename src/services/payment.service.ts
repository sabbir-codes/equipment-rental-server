import { collections } from "../config/collections.js";
import { clientAppUrl } from "../config/env.js";
import { getPaymentGateway, type CheckoutSession, type StripeEvent } from "../config/stripe.js";
import { CHECKOUT_SESSION_MINUTES } from "../constants/booking.js";
import { newPaymentDoc, toBookingView } from "../models/booking.model.js";
import type { BookingDoc } from "../types/booking.js";
import type { AuthUser } from "../types/user.js";
import { AppError } from "../utils/app-error.js";
import { toDateOnly } from "../utils/dates.js";
import { toObjectId } from "../utils/object-id.js";
import type { AdminBookingTarget } from "../validators/admin.js";
import type { CreateBookingInput } from "../validators/booking.js";
import { createBooking, reconfirmLapsedBooking } from "./booking.service.js";

const now = () => new Date();

// ---------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------

/**
 * 1. Creates a pending/unpaid booking (server-side price + availability, units held).
 * 2. Creates a Stripe Checkout Session for exactly that stored amount.
 * 3. Records a pending payment. The client is redirected to `url`.
 * Payment is only ever confirmed by a verified webhook (or a server-side Stripe lookup).
 */
export async function startCheckout(input: CreateBookingInput, customer: AuthUser) {
  const gateway = getPaymentGateway(); // 503 before creating anything if Stripe isn't configured
  const booking = await createBooking(input, customer);
  const bookingId = booking._id.toHexString();

  let session: Pick<CheckoutSession, "id" | "url">;
  try {
    session = await gateway.createCheckoutSession({
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: booking.currency,
            unit_amount: booking.totalAmountCents,
            product_data: {
              name: `${booking.equipment.name} rental`,
              description: `${toDateOnly(booking.startDate)} to ${toDateOnly(booking.endDate)} · ${booking.days} day(s) · ${booking.quantity} unit(s)`,
            },
          },
        },
      ],
      customer_email: customer.email,
      client_reference_id: bookingId,
      metadata: { bookingId },
      payment_intent_data: { metadata: { bookingId } },
      expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_SESSION_MINUTES * 60,
      success_url: `${clientAppUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientAppUrl}/payment/cancel?booking=${bookingId}`,
    });
  } catch (error) {
    // Release the hold immediately; nothing was charged.
    await collections
      .bookings()
      .updateOne({ _id: booking._id }, { $set: { bookingStatus: "cancelled", holdExpiresAt: null, updatedAt: now() } });
    console.error("[payments] Stripe session creation failed:", (error as Error).message);
    throw new AppError(502, "Couldn't start the payment. Please try again.");
  }

  await collections.bookings().updateOne({ _id: booking._id }, { $set: { stripeSessionId: session.id, updatedAt: now() } });
  await collections.payments().insertOne(newPaymentDoc({ ...booking, stripeSessionId: session.id }, session.id));

  return { url: session.url, sessionId: session.id, bookingId };
}

// ---------------------------------------------------------------------------
// Webhook handling (all transitions are conditional -> idempotent and order-safe)
// ---------------------------------------------------------------------------

async function findBookingForSession(session: CheckoutSession) {
  return collections.bookings().findOne({ stripeSessionId: session.id });
}

const paymentIntentId = (session: CheckoutSession) =>
  typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);

/** Payment verified as received. Never downgrades; safe to call any number of times. */
async function markPaid(session: CheckoutSession): Promise<string> {
  const booking = await findBookingForSession(session);
  if (!booking) return "ignored: unknown session";
  if (booking.paymentStatus === "paid" || booking.paymentStatus === "refunded") return "duplicate: already processed";

  if (session.amount_total !== booking.totalAmountCents || session.currency !== booking.currency) {
    console.error(`[payments] amount mismatch for booking ${booking._id}: ${session.amount_total} ${session.currency}`);
  }

  const intentId = paymentIntentId(session);
  await collections.payments().updateOne(
    { stripeSessionId: session.id, status: { $nin: ["succeeded", "refunded"] } },
    {
      $set: {
        status: "succeeded",
        stripePaymentIntentId: intentId,
        amountCents: session.amount_total ?? booking.totalAmountCents,
        currency: session.currency ?? booking.currency,
        paidAt: now(),
        updatedAt: now(),
      },
    },
  );

  // Normal path: the hold is still active.
  const confirmed = await collections.bookings().updateOne(
    { _id: booking._id, bookingStatus: "pending", paymentStatus: "unpaid" },
    { $set: { bookingStatus: "confirmed", paymentStatus: "paid", holdExpiresAt: null, updatedAt: now() } },
  );
  if (confirmed.modifiedCount === 1) return "confirmed";

  // Rare path: the hold lapsed before Stripe reported success. Re-check units; refund if gone.
  const fresh = await collections.bookings().findOne({ _id: booking._id });
  if (!fresh || fresh.paymentStatus === "paid" || fresh.paymentStatus === "refunded") return "duplicate: already processed";
  if ((await reconfirmLapsedBooking(fresh)) === "confirmed") return "confirmed (after lapsed hold)";

  if (intentId) await getPaymentGateway().refundPaymentIntent(intentId);
  await collections.bookings().updateOne(
    { _id: booking._id, paymentStatus: { $ne: "refunded" } },
    { $set: { bookingStatus: "cancelled", paymentStatus: "refunded", holdExpiresAt: null, updatedAt: now() } },
  );
  await collections.payments().updateOne({ stripeSessionId: session.id }, { $set: { status: "refunded", updatedAt: now() } });
  return "refunded: units no longer available";
}

/** Asynchronous payment method failed. Only affects bookings that aren't paid. */
async function markFailed(session: CheckoutSession): Promise<string> {
  const booking = await findBookingForSession(session);
  if (!booking) return "ignored: unknown session";
  const r = await collections.bookings().updateOne(
    { _id: booking._id, paymentStatus: "unpaid" },
    { $set: { paymentStatus: "failed", bookingStatus: "cancelled", holdExpiresAt: null, updatedAt: now() } },
  );
  await collections.payments().updateOne(
    { stripeSessionId: session.id, status: "pending" },
    { $set: { status: "failed", updatedAt: now() } },
  );
  return r.modifiedCount ? "failed" : "duplicate: already processed";
}

/** Checkout abandoned/expired. Releases the hold if still unpaid. */
async function markExpired(session: CheckoutSession): Promise<string> {
  const booking = await findBookingForSession(session);
  if (!booking) return "ignored: unknown session";
  const b = await collections.bookings().updateOne(
    { _id: booking._id, paymentStatus: "unpaid", bookingStatus: "pending" },
    { $set: { bookingStatus: "cancelled", holdExpiresAt: null, updatedAt: now() } },
  );
  const p = await collections.payments().updateOne(
    { stripeSessionId: session.id, status: "pending" },
    { $set: { status: "expired", updatedAt: now() } },
  );
  return b.modifiedCount || p.modifiedCount ? "expired" : "duplicate: already processed";
}

/** Dispatches a signature-verified Stripe event. Unrelated event types are acknowledged and ignored. */
export async function handleStripeEvent(event: StripeEvent): Promise<string> {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      // Card payments are "paid" here; delayed methods report "unpaid" and settle via async events.
      if (session.payment_status === "paid" || session.payment_status === "no_payment_required") return markPaid(session);
      return "awaiting asynchronous payment";
    }
    case "checkout.session.async_payment_succeeded":
      return markPaid(event.data.object);
    case "checkout.session.async_payment_failed":
      return markFailed(event.data.object);
    case "checkout.session.expired":
      return markExpired(event.data.object);
    default:
      return `ignored: ${event.type}`;
  }
}

// ---------------------------------------------------------------------------
// Customer-facing status + cancel
// ---------------------------------------------------------------------------

async function ownBookingBySession(sessionId: string, customerId: string): Promise<BookingDoc> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) throw new AppError(400, "Invalid session id");
  const booking = await collections.bookings().findOne({ stripeSessionId: sessionId, customerId });
  if (!booking) throw new AppError(404, "Booking not found");
  return booking;
}

/**
 * Status for the success page. Reads the database (updated by webhooks). If the webhook
 * hasn't arrived yet, asks Stripe directly (server-to-server) — the browser redirect itself
 * is never treated as proof of payment.
 */
export async function getCheckoutStatus(sessionId: string, customer: AuthUser) {
  let booking = await ownBookingBySession(sessionId, customer.id);

  if (booking.paymentStatus === "unpaid" && booking.bookingStatus === "pending") {
    const session = await getPaymentGateway().retrieveCheckoutSession(sessionId);
    if (session.status === "complete" && (session.payment_status === "paid" || session.payment_status === "no_payment_required")) {
      await markPaid(session);
    } else if (session.status === "expired") {
      await markExpired(session);
    }
    booking = (await collections.bookings().findOne({ _id: booking._id }))!;
  }

  const payment = await collections.payments().findOne({ stripeSessionId: sessionId });
  return {
    booking: toBookingView(booking),
    payment: payment && {
      status: payment.status,
      amount: payment.amountCents / 100,
      currency: payment.currency,
      paidAt: payment.paidAt ?? null,
      transactionId: payment.stripePaymentIntentId ?? null,
    },
  };
}

/** Cancel page: expires the Stripe session so the held units are released right away. */
export async function cancelCheckout(bookingIdParam: string, customer: AuthUser) {
  const booking = await collections.bookings().findOne({ _id: toObjectId(bookingIdParam, "bookingId"), customerId: customer.id });
  if (!booking) throw new AppError(404, "Booking not found");
  if (booking.paymentStatus !== "unpaid" || booking.bookingStatus !== "pending") {
    return toBookingView(booking); // already paid, failed or cancelled — nothing to do
  }

  if (booking.stripeSessionId) {
    try {
      await getPaymentGateway().expireCheckoutSession(booking.stripeSessionId);
    } catch {
      // Session may have just completed; reconcile from Stripe instead of guessing.
      const status = await getCheckoutStatus(booking.stripeSessionId, customer);
      return status.booking;
    }
    await markExpired({ id: booking.stripeSessionId } as CheckoutSession);
  } else {
    await collections.bookings().updateOne(
      { _id: booking._id, paymentStatus: "unpaid" },
      { $set: { bookingStatus: "cancelled", holdExpiresAt: null, updatedAt: now() } },
    );
  }
  return toBookingView((await collections.bookings().findOne({ _id: booking._id }))!);
}

// ---------------------------------------------------------------------------
// Admin rental management
// ---------------------------------------------------------------------------

/**
 * Admin moves a booking through its lifecycle:
 *   confirmed -> active -> completed (paid bookings only)
 *   pending (unpaid) -> cancelled      : releases the hold, expires the Stripe session
 *   confirmed/active (paid) -> cancelled: refunds the payment through Stripe
 * Every transition is conditional on the current state, so repeats can't double-refund.
 */
export async function adminSetBookingStatus(bookingIdParam: string, target: AdminBookingTarget) {
  const _id = toObjectId(bookingIdParam, "bookingId");
  const booking = await collections.bookings().findOne({ _id });
  if (!booking) throw new AppError(404, "Booking not found");

  const conflict = () =>
    new AppError(409, `Can't change a ${booking.bookingStatus}/${booking.paymentStatus} booking to ${target}`);
  const set = (fields: Partial<BookingDoc>) => ({ $set: { ...fields, updatedAt: now() } });

  if (target === "active" || target === "completed") {
    const from = target === "active" ? ["confirmed"] : ["confirmed", "active"];
    const r = await collections
      .bookings()
      .updateOne({ _id, paymentStatus: "paid", bookingStatus: { $in: from as BookingDoc["bookingStatus"][] } }, set({ bookingStatus: target }));
    if (!r.modifiedCount) throw conflict();
  } else if (booking.paymentStatus === "unpaid" && booking.bookingStatus === "pending") {
    if (booking.stripeSessionId) {
      await getPaymentGateway()
        .expireCheckoutSession(booking.stripeSessionId)
        .catch(() => undefined); // already expired/completed: the webhook reconciles
      await collections.payments().updateOne({ stripeSessionId: booking.stripeSessionId, status: "pending" }, { $set: { status: "expired", updatedAt: now() } });
    }
    const r = await collections
      .bookings()
      .updateOne({ _id, paymentStatus: "unpaid", bookingStatus: "pending" }, set({ bookingStatus: "cancelled", holdExpiresAt: null }));
    if (!r.modifiedCount) throw conflict();
  } else if (booking.paymentStatus === "paid" && ["confirmed", "active"].includes(booking.bookingStatus)) {
    // Claim the booking first so concurrent requests can't refund twice.
    const claimed = await collections
      .bookings()
      .findOneAndUpdate(
        { _id, paymentStatus: "paid", bookingStatus: { $in: ["confirmed", "active"] } },
        set({ bookingStatus: "cancelled" }),
        { returnDocument: "after" },
      );
    if (!claimed) throw conflict();
    const payment = await collections.payments().findOne({ bookingId: _id, status: "succeeded" });
    if (payment?.stripePaymentIntentId) {
      try {
        await getPaymentGateway().refundPaymentIntent(payment.stripePaymentIntentId);
      } catch (error) {
        // Roll back so the admin can retry; nothing was refunded.
        await collections.bookings().updateOne({ _id }, set({ bookingStatus: booking.bookingStatus }));
        console.error("[payments] refund failed:", (error as Error).message);
        throw new AppError(502, "Refund failed at Stripe; the booking was not cancelled");
      }
      await collections.payments().updateOne({ _id: payment._id }, { $set: { status: "refunded", updatedAt: now() } });
    }
    await collections.bookings().updateOne({ _id }, set({ paymentStatus: "refunded" }));
  } else {
    throw conflict();
  }

  return toBookingView((await collections.bookings().findOne({ _id }))!);
}
