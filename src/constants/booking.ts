/**
 * Booking lifecycle (what is happening with the rental):
 *   pending   -> created at checkout, awaiting payment (holds units until holdExpiresAt)
 *   confirmed -> paid; units are reserved for the dates
 *   active    -> rental period in progress
 *   completed -> rental period ended
 *   cancelled -> expired/abandoned checkout or cancelled by admin
 */
export const BOOKING_STATUSES = ["pending", "confirmed", "active", "completed", "cancelled"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** Paid bookings in these states reserve units for their date range. */
export const RESERVING_BOOKING_STATUSES = ["confirmed", "active"] as const satisfies readonly BookingStatus[];

/**
 * How long an unpaid (pending) booking holds its units while the customer pays.
 * Longer than the Stripe Checkout session (which Stripe requires to be >= 30 min), so a
 * customer can never complete payment after their hold has lapsed.
 */
export const BOOKING_HOLD_MINUTES = 35;
export const CHECKOUT_SESSION_MINUTES = 31;

/** Payment state of a booking — tracked separately from the booking lifecycle. */
export const BOOKING_PAYMENT_STATUSES = ["unpaid", "paid", "failed", "refunded"] as const;
export type BookingPaymentStatus = (typeof BOOKING_PAYMENT_STATUSES)[number];

/** State of a single payment transaction in the payments collection. */
export const PAYMENT_STATUSES = ["pending", "succeeded", "failed", "expired", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
