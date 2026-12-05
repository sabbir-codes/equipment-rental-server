import type { ObjectId } from "mongodb";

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

const MAX_RENTAL_DAYS = 365;

export function parseQuoteInput(body: unknown): QuoteInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const equipmentId = toObjectId(b.equipmentId, "equipmentId");
  const startDate = parseDateOnly(b.startDate, "startDate");
  const endDate = parseDateOnly(b.endDate, "endDate");
  const quantity = Number(b.quantity);

  // Allow "today" in any timezone: compare against yesterday (UTC).
  const earliest = startOfUtcDay(new Date(Date.now() - DAY_MS));
  if (startDate < earliest) throw new AppError(400, "Start date cannot be in the past");
  if (endDate < startDate) throw new AppError(400, "End date must be on or after the start date");
  if (rentalDays(startDate, endDate) > MAX_RENTAL_DAYS) {
    throw new AppError(400, `Rental period cannot exceed ${MAX_RENTAL_DAYS} days`);
  }
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new AppError(400, "Quantity must be a whole number of at least 1");
  }

  return { equipmentId, startDate, endDate, quantity };
}
