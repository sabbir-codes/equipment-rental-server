import { ObjectId, type ClientSession, type Filter } from "mongodb";

import { collections } from "../config/collections.js";
import { getMongoClient } from "../config/db.js";
import { RESERVING_BOOKING_STATUSES } from "../constants/booking.js";
import { newBookingDoc, toBookingView } from "../models/booking.model.js";
import type { BookingDoc } from "../types/booking.js";
import type { EquipmentDoc } from "../types/equipment.js";
import type { AuthUser } from "../types/user.js";
import { AppError } from "../utils/app-error.js";
import { DAY_MS, toDateOnly } from "../utils/dates.js";
import { fromCents } from "../utils/money.js";
import { calculateRentalTotalCents, rentalDays } from "../utils/pricing.js";
import type { BookingListQuery, CreateBookingInput, QuoteInput } from "../validators/booking.js";

/**
 * Bookings that hold units right now: paid ones (confirmed/active), plus unpaid
 * checkouts whose hold hasn't expired yet.
 */
export function holdingBookingsFilter(now = new Date()): Filter<BookingDoc> {
  return {
    $or: [
      { bookingStatus: { $in: [...RESERVING_BOOKING_STATUSES] } },
      { bookingStatus: "pending", paymentStatus: "unpaid", holdExpiresAt: { $gt: now } },
    ],
  };
}

/** Lazily cancels unpaid checkouts whose hold has lapsed (keeps statuses truthful). */
export async function expireStaleHolds(now = new Date()) {
  await collections.bookings().updateMany(
    { bookingStatus: "pending", paymentStatus: "unpaid", holdExpiresAt: { $lte: now } },
    { $set: { bookingStatus: "cancelled", holdExpiresAt: null, updatedAt: now } },
  );
}

/**
 * Peak number of units held on any single day of a range, given bookings that overlap it.
 * Sweep line: +quantity on a booking's first day, -quantity the day after its last day.
 * (Summing every overlapping booking would over-count bookings that don't overlap each other.)
 */
export function peakReservedUnits(
  bookings: { startDate: Date; endDate: Date; quantity: number }[],
  range: { startDate: Date; endDate: Date },
): number {
  const events: [time: number, delta: number][] = [];
  for (const b of bookings) {
    const start = Math.max(b.startDate.getTime(), range.startDate.getTime());
    const endExclusive = Math.min(b.endDate.getTime(), range.endDate.getTime()) + DAY_MS;
    if (start < endExclusive) events.push([start, b.quantity], [endExclusive, -b.quantity]);
  }
  // At the same instant, process releases before new holds.
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let current = 0;
  let peak = 0;
  for (const [, delta] of events) {
    current += delta;
    peak = Math.max(peak, current);
  }
  return peak;
}

/** Peak units of an item held on any day within [start, end]. */
async function reservedUnits(input: QuoteInput, session?: ClientSession): Promise<number> {
  const overlapping = await collections
    .bookings()
    .find(
      {
        equipmentId: input.equipmentId,
        startDate: { $lte: input.endDate },
        endDate: { $gte: input.startDate },
        ...holdingBookingsFilter(),
      },
      { session, projection: { startDate: 1, endDate: 1, quantity: 1 } },
    )
    .toArray();
  return peakReservedUnits(overlapping, input);
}

function assertAvailable(equipment: EquipmentDoc, reserved: number, quantity: number) {
  const available = Math.max(0, equipment.availableQuantity - reserved);
  if (quantity > available) {
    throw new AppError(
      409,
      available === 0
        ? "This equipment is fully booked for the selected dates"
        : `Only ${available} unit(s) available for the selected dates`,
    );
  }
  return available;
}

function price(equipment: EquipmentDoc, input: QuoteInput) {
  const days = rentalDays(input.startDate, input.endDate);
  const { units, totalCents } = calculateRentalTotalCents(
    equipment.rentalPriceCents,
    equipment.rentalType,
    days,
    input.quantity,
  );
  return { days, units, totalCents };
}

/**
 * Server-authoritative price + availability check for a prospective booking.
 * The client shows its own estimate, but only this result is trusted.
 */
export async function quoteBooking(input: QuoteInput) {
  const equipment = await collections.equipment().findOne({ _id: input.equipmentId, status: "approved" });
  if (!equipment) throw new AppError(404, "Equipment not found");

  const available = assertAvailable(equipment, await reservedUnits(input), input.quantity);
  const { days, units, totalCents } = price(equipment, input);

  return {
    equipmentId: equipment._id.toHexString(),
    startDate: toDateOnly(input.startDate),
    endDate: toDateOnly(input.endDate),
    quantity: input.quantity,
    days,
    billableUnits: units,
    rentalType: equipment.rentalType,
    unitPrice: fromCents(equipment.rentalPriceCents),
    totalAmount: fromCents(totalCents),
    available,
  };
}

/**
 * Creates a pending/unpaid booking that holds units for BOOKING_HOLD_MINUTES.
 *
 * Runs in a transaction that first writes a fresh `bookingLock` on the equipment document:
 * concurrent bookings for the same item then conflict on that write, MongoDB retries the
 * loser, and its availability check sees the winner's booking — so units can't be oversold.
 */
export async function createBooking(input: CreateBookingInput, customer: AuthUser): Promise<BookingDoc> {
  const session = getMongoClient().startSession();
  try {
    let created: BookingDoc | undefined;
    await session.withTransaction(async () => {
      const equipment = await collections
        .equipment()
        .findOneAndUpdate(
          { _id: input.equipmentId, status: "approved" },
          { $set: { bookingLock: new ObjectId() } },
          { session, returnDocument: "after" },
        );
      if (!equipment) throw new AppError(404, "Equipment not found");

      const duplicate = await collections.bookings().countDocuments(
        {
          equipmentId: input.equipmentId,
          customerId: customer.id,
          startDate: { $lte: input.endDate },
          endDate: { $gte: input.startDate },
          ...holdingBookingsFilter(),
        },
        { session, limit: 1 },
      );
      if (duplicate) throw new AppError(409, "You already have a booking for this equipment on these dates");

      assertAvailable(equipment, await reservedUnits(input, session), input.quantity);

      const { days, totalCents } = price(equipment, input);
      created = newBookingDoc({
        equipment,
        customer,
        startDate: input.startDate,
        endDate: input.endDate,
        days,
        quantity: input.quantity,
        totalAmountCents: totalCents,
        contactNumber: input.contactNumber,
        deliveryAddress: input.deliveryAddress,
        notes: input.notes,
      });
      await collections.bookings().insertOne(created, { session });
    });
    return created!;
  } finally {
    await session.endSession();
  }
}

/**
 * A payment succeeded for a booking that is no longer holding units (its hold lapsed and it
 * was cancelled). Re-checks availability under the same equipment lock as createBooking:
 * confirms it if the units are still free, otherwise reports a conflict so the caller refunds.
 */
export async function reconfirmLapsedBooking(booking: BookingDoc): Promise<"confirmed" | "conflict"> {
  const session = getMongoClient().startSession();
  try {
    let outcome: "confirmed" | "conflict" = "conflict";
    await session.withTransaction(async () => {
      const equipment = await collections
        .equipment()
        .findOneAndUpdate({ _id: booking.equipmentId }, { $set: { bookingLock: new ObjectId() } }, { session, returnDocument: "after" });
      const reserved = await reservedUnits(booking, session);
      if (!equipment || booking.quantity > equipment.availableQuantity - reserved) {
        outcome = "conflict";
        return;
      }
      await collections.bookings().updateOne(
        { _id: booking._id },
        { $set: { bookingStatus: "confirmed", paymentStatus: "paid", holdExpiresAt: null, updatedAt: new Date() } },
        { session },
      );
      outcome = "confirmed";
    });
    return outcome;
  } finally {
    await session.endSession();
  }
}

async function listBookings(filter: Filter<BookingDoc>, q: BookingListQuery) {
  await expireStaleHolds();
  const where: Filter<BookingDoc> = {
    ...filter,
    ...(q.bookingStatus && { bookingStatus: q.bookingStatus }),
    ...(q.paymentStatus && { paymentStatus: q.paymentStatus }),
  };
  const [docs, total] = await Promise.all([
    collections
      .bookings()
      .find(where)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .toArray(),
    collections.bookings().countDocuments(where),
  ]);
  return {
    items: docs.map(toBookingView),
    meta: { page: q.page, limit: q.limit, total, totalPages: Math.max(1, Math.ceil(total / q.limit)) },
  };
}

/** "My Rentals": bookings made by the current customer. */
export const listCustomerBookings = (customerId: string, q: BookingListQuery) => listBookings({ customerId }, q);

/** "My Equipment Rentals": bookings of the current owner's equipment. */
export const listOwnerBookings = (ownerId: string, q: BookingListQuery) => listBookings({ ownerId }, q);

/** Admin "All Rentals". */
export const listAllBookings = (q: BookingListQuery) => listBookings({}, q);
