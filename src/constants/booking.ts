/**
 * Booking lifecycle (what is happening with the rental):
 *   pending   -> created at checkout, awaiting payment
 *   confirmed -> paid; units are reserved for the dates
 *   active    -> rental period in progress
 *   completed -> rental period ended
 *   cancelled -> abandoned/expired checkout or cancelled by admin
 */
export const BOOKING_STATUSES = ["pending", "confirmed", "active", "completed", "cancelled"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** Bookings in these states hold units for their date range. */
export const RESERVING_BOOKING_STATUSES = ["confirmed", "active"] as const satisfies readonly BookingStatus[];

/** Payment state of a booking — tracked separately from the booking lifecycle. */
export const BOOKING_PAYMENT_STATUSES = ["unpaid", "paid", "failed", "refunded"] as const;
export type BookingPaymentStatus = (typeof BOOKING_PAYMENT_STATUSES)[number];

/** State of a single payment transaction in the payments collection. */
export const PAYMENT_STATUSES = ["pending", "succeeded", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
