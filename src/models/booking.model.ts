import { ObjectId } from "mongodb";

import { BOOKING_HOLD_MINUTES } from "../constants/booking.js";
import type { BookingDoc, PaymentDoc } from "../types/booking.js";
import type { EquipmentDoc, PersonSnapshot } from "../types/equipment.js";
import { toDateOnly } from "../utils/dates.js";
import { CURRENCY, fromCents } from "../utils/money.js";

export interface NewBookingInput {
  equipment: EquipmentDoc;
  customer: { id: string } & PersonSnapshot;
  startDate: Date;
  endDate: Date;
  days: number;
  quantity: number;
  /** Server-calculated total, integer cents. */
  totalAmountCents: number;
  contactNumber: string;
  deliveryAddress: string;
  notes?: string | null;
}

/** New bookings start pending/unpaid; payment success moves them to confirmed/paid. */
export function newBookingDoc(input: NewBookingInput): BookingDoc {
  const now = new Date();
  const { equipment, customer } = input;
  return {
    _id: new ObjectId(),
    equipmentId: equipment._id,
    customerId: customer.id,
    ownerId: equipment.ownerId,
    equipment: { name: equipment.name, image: equipment.image, rentalType: equipment.rentalType },
    customer: { name: customer.name, email: customer.email, image: customer.image ?? null },
    owner: equipment.owner,
    startDate: input.startDate,
    endDate: input.endDate,
    days: input.days,
    quantity: input.quantity,
    unitPriceCents: equipment.rentalPriceCents,
    totalAmountCents: input.totalAmountCents,
    currency: CURRENCY,
    contactNumber: input.contactNumber,
    deliveryAddress: input.deliveryAddress,
    notes: input.notes ?? null,
    bookingStatus: "pending",
    paymentStatus: "unpaid",
    holdExpiresAt: new Date(now.getTime() + BOOKING_HOLD_MINUTES * 60_000),
    stripeSessionId: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** API shape for booking tables (decimal amounts, YYYY-MM-DD dates). */
export function toBookingView(doc: BookingDoc) {
  return {
    _id: doc._id.toHexString(),
    equipmentId: doc.equipmentId.toHexString(),
    equipment: doc.equipment,
    customer: { id: doc.customerId, ...doc.customer },
    owner: { id: doc.ownerId, ...doc.owner },
    startDate: toDateOnly(doc.startDate),
    endDate: toDateOnly(doc.endDate),
    days: doc.days,
    quantity: doc.quantity,
    unitPrice: fromCents(doc.unitPriceCents),
    totalAmount: fromCents(doc.totalAmountCents),
    currency: doc.currency,
    contactNumber: doc.contactNumber,
    deliveryAddress: doc.deliveryAddress,
    notes: doc.notes ?? null,
    bookingStatus: doc.bookingStatus,
    paymentStatus: doc.paymentStatus,
    holdExpiresAt: doc.holdExpiresAt,
    bookedAt: doc.createdAt,
  };
}

/** A pending payment record created alongside the Stripe Checkout session. */
export function newPaymentDoc(booking: BookingDoc, stripeSessionId: string): PaymentDoc {
  const now = new Date();
  return {
    _id: new ObjectId(),
    bookingId: booking._id,
    equipmentId: booking.equipmentId,
    customerId: booking.customerId,
    ownerId: booking.ownerId,
    amountCents: booking.totalAmountCents,
    currency: booking.currency,
    provider: "stripe",
    stripeSessionId,
    stripePaymentIntentId: null,
    status: "pending",
    paidAt: null,
    createdAt: now,
    updatedAt: now,
  };
}
