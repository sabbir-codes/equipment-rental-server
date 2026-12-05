import type { ObjectId } from "mongodb";

import { BOOKING_PAYMENT_STATUSES, BOOKING_STATUSES, type BookingPaymentStatus, type BookingStatus } from "../constants/booking.js";
import { AppError } from "../utils/app-error.js";
import { DAY_MS, parseDateOnly, startOfUtcDay } from "../utils/dates.js";
import { toObjectId } from "../utils/object-id.js";
import { rentalDays } from "../utils/pricing.js";

export interface QuoteInput {
  equipmentId: ObjectId;
  startDate: Date;
  endDate: Date;
  quantity: number;
}

export interface CreateBookingInput extends QuoteInput {
  contactNumber: string;
  deliveryAddress: string;
  notes: string | null;
}

export const MAX_RENTAL_DAYS = 365;

function asObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new AppError(400, "Request body must be a JSON object");
  return body as Record<string, unknown>;
}

/** Dates and quantity, shared by quote and create. */
export function parseQuoteInput(body: unknown): QuoteInput {
  const b = asObject(body);
  const equipmentId = toObjectId(b.equipmentId, "equipmentId");
  const startDate = parseDateOnly(b.startDate, "startDate");
  const endDate = parseDateOnly(b.endDate, "endDate");
  const quantity = b.quantity;

  // Allow "today" in any timezone: compare against yesterday (UTC).
  const earliest = startOfUtcDay(new Date(Date.now() - DAY_MS));
  if (startDate < earliest) throw new AppError(400, "Start date cannot be in the past");
  if (endDate < startDate) throw new AppError(400, "End date must be on or after the start date");
  if (rentalDays(startDate, endDate) > MAX_RENTAL_DAYS) {
    throw new AppError(400, `Rental period cannot exceed ${MAX_RENTAL_DAYS} days`);
  }
  if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > 1000) {
    throw new AppError(400, "Quantity must be a whole number between 1 and 1000");
  }

  return { equipmentId, startDate, endDate, quantity: quantity as number };
}

/** Server-controlled booking fields a client must never send. */
const PROTECTED_FIELDS = [
  "totalAmount", "totalAmountCents", "unitPrice", "unitPriceCents", "days", "currency",
  "customerId", "ownerId", "customer", "owner", "equipment",
  "bookingStatus", "paymentStatus", "status", "holdExpiresAt", "stripeSessionId", "createdAt", "updatedAt", "_id",
];
const CREATE_FIELDS = ["equipmentId", "startDate", "endDate", "quantity", "contactNumber", "deliveryAddress", "notes"];

/** POST /api/bookings body. Amounts and identities are always derived on the server. */
export function parseCreateBooking(body: unknown): CreateBookingInput {
  const b = asObject(body);
  const protectedSent = Object.keys(b).filter((k) => PROTECTED_FIELDS.includes(k));
  if (protectedSent.length) {
    throw new AppError(400, `These fields are set by the server and cannot be sent: ${protectedSent.join(", ")}`);
  }
  const unknown = Object.keys(b).filter((k) => !CREATE_FIELDS.includes(k));
  if (unknown.length) throw new AppError(400, `Unknown field(s): ${unknown.join(", ")}`);

  const contact = typeof b.contactNumber === "string" ? b.contactNumber.trim() : "";
  if (!/^\+?[0-9][0-9\s-]{6,15}$/.test(contact)) throw new AppError(400, "contactNumber must be a valid phone number");

  const address = typeof b.deliveryAddress === "string" ? b.deliveryAddress.trim() : "";
  if (address.length < 5 || address.length > 200) {
    throw new AppError(400, "deliveryAddress must be between 5 and 200 characters");
  }

  let notes: string | null = null;
  if (b.notes !== undefined && b.notes !== null && b.notes !== "") {
    if (typeof b.notes !== "string" || b.notes.trim().length > 500) throw new AppError(400, "notes must be at most 500 characters");
    notes = b.notes.trim() || null;
  }

  return { ...parseQuoteInput(b), contactNumber: contact, deliveryAddress: address, notes };
}

export interface BookingListQuery {
  page: number;
  limit: number;
  bookingStatus?: BookingStatus;
  paymentStatus?: BookingPaymentStatus;
}

/** ?page=&limit=&bookingStatus=&paymentStatus= for booking tables. */
export function parseBookingListQuery(query: Record<string, unknown>): BookingListQuery {
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined;
  const int = (v: unknown, name: string, fallback: number, max: number) => {
    const raw = one(v);
    if (raw === undefined || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > max) throw new AppError(400, `Invalid ${name}`);
    return n;
  };
  const pick = <T extends string>(v: unknown, allowed: readonly T[], name: string): T | undefined => {
    const raw = one(v);
    if (raw === undefined || raw === "") return undefined;
    if (!allowed.includes(raw as T)) throw new AppError(400, `Invalid ${name}`);
    return raw as T;
  };
  return {
    page: int(query.page, "page", 1, 10_000),
    limit: int(query.limit, "limit", 20, 100),
    bookingStatus: pick(query.bookingStatus, BOOKING_STATUSES, "bookingStatus"),
    paymentStatus: pick(query.paymentStatus, BOOKING_PAYMENT_STATUSES, "paymentStatus"),
  };
}
