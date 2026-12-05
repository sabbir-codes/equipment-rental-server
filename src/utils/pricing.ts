import type { RentalType } from "../constants/equipment.js";
import { DAY_MS } from "./dates.js";

/** Inclusive day count: a booking from the 1st to the 3rd is 3 days. Dates are UTC midnights. */
export function rentalDays(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
}

/** Number of billing periods for the equipment's rental type (partial periods round up). */
export function billableUnits(days: number, rentalType: RentalType): number {
  if (rentalType === "weekly") return Math.ceil(days / 7);
  if (rentalType === "monthly") return Math.ceil(days / 30);
  return days;
}

/** Integer-cent arithmetic only — no rounding drift. */
export function calculateRentalTotalCents(
  unitPriceCents: number,
  rentalType: RentalType,
  days: number,
  quantity: number,
) {
  const units = billableUnits(days, rentalType);
  return { units, totalCents: unitPriceCents * units * quantity };
}
