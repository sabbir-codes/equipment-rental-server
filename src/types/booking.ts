import type { ObjectId } from "mongodb";

import type { BookingPaymentStatus, BookingStatus, PaymentStatus } from "../constants/booking.js";
import type { RentalType } from "../constants/equipment.js";
import type { PersonSnapshot } from "./equipment.js";

export type { BookingPaymentStatus, BookingStatus, PaymentStatus };

/** `bookings` collection. One document per checkout. */
export interface BookingDoc {
  _id: ObjectId;
  equipmentId: ObjectId;
  /** Renter — scopes "My Rentals". */
  customerId: string;
  /** Equipment owner at booking time — scopes "My Equipment Rentals". */
  ownerId: string;

  /** Snapshots so tables render without joins and survive later edits. */
  equipment: { name: string; image: string; rentalType: RentalType };
  customer: PersonSnapshot;
  owner: PersonSnapshot;

  /** Calendar days (UTC midnight), inclusive. */
  startDate: Date;
  endDate: Date;
  days: number;
  quantity: number;

  /** Price per period and total, integer cents, fixed at booking time. */
  unitPriceCents: number;
  totalAmountCents: number;
  currency: string;

  contactNumber: string;
  deliveryAddress: string;
  notes?: string | null;

  bookingStatus: BookingStatus;
  paymentStatus: BookingPaymentStatus;
  /** While pending/unpaid, units are held until this time; null once paid or cancelled. */
  holdExpiresAt: Date | null;
  stripeSessionId?: string | null;

  createdAt: Date;
  updatedAt: Date;
}

/** `favorites` collection. Unique per (userId, equipmentId). */
export interface FavoriteDoc {
  _id: ObjectId;
  /** Customer's user id. */
  userId: string;
  equipmentId: ObjectId;
  createdAt: Date;
}

/** `payments` collection. One document per Stripe Checkout session. */
export interface PaymentDoc {
  _id: ObjectId;
  bookingId: ObjectId;
  equipmentId: ObjectId;
  customerId: string;
  ownerId: string;
  /** Charged amount, integer cents. */
  amountCents: number;
  currency: string;
  provider: "stripe";
  stripeSessionId: string;
  stripePaymentIntentId?: string | null;
  status: PaymentStatus;
  /** When the payment succeeded (for revenue/earnings by month). */
  paidAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
