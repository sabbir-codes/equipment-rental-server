import { collections } from "../config/collections.js";
import { RESERVING_BOOKING_STATUSES } from "../constants/booking.js";
import { AppError } from "../utils/app-error.js";
import { toDateOnly } from "../utils/dates.js";
import { fromCents } from "../utils/money.js";
import { calculateRentalTotalCents, rentalDays } from "../utils/pricing.js";
import type { QuoteInput } from "../validators/booking.js";

/** Units of an item already reserved by bookings overlapping [start, end]. */
async function reservedUnits(input: QuoteInput): Promise<number> {
  const [row] = await collections
    .bookings()
    .aggregate<{ total: number }>([
      {
        $match: {
          equipmentId: input.equipmentId,
          bookingStatus: { $in: RESERVING_BOOKING_STATUSES },
          startDate: { $lte: input.endDate },
          endDate: { $gte: input.startDate },
        },
      },
      { $group: { _id: null, total: { $sum: "$quantity" } } },
    ])
    .toArray();
  return row?.total ?? 0;
}

/**
 * Server-authoritative price + availability check for a prospective booking.
 * The client shows its own estimate, but only this result is trusted.
 */
export async function quoteBooking(input: QuoteInput) {
  const equipment = await collections.equipment().findOne({ _id: input.equipmentId, status: "approved" });
  if (!equipment) throw new AppError(404, "Equipment not found");

  const available = Math.max(0, equipment.availableQuantity - (await reservedUnits(input)));
  if (input.quantity > available) {
    throw new AppError(
      409,
      available === 0
        ? "This equipment is fully booked for the selected dates"
        : `Only ${available} unit(s) available for the selected dates`,
    );
  }

  const days = rentalDays(input.startDate, input.endDate);
  const { units, totalCents } = calculateRentalTotalCents(
    equipment.rentalPriceCents,
    equipment.rentalType,
    days,
    input.quantity,
  );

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
