import { AppError } from "./app-error.js";

/**
 * Date convention: timestamps (createdAt, paidAt, ...) are BSON Dates in UTC.
 * Calendar days (rental start/end) are BSON Dates at 00:00:00.000Z and are exchanged
 * with clients as "YYYY-MM-DD" strings, so they never shift with the viewer's timezone.
 */
export const DAY_MS = 86_400_000;

/** "2026-12-24" -> Date(2026-12-24T00:00:00.000Z). Throws 400 on bad input. */
export function parseDateOnly(value: unknown, field: string): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new AppError(400, `${field} must be a date in YYYY-MM-DD format`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new AppError(400, `${field} is not a valid date`);
  }
  return date;
}

/** Date(2026-12-24T00:00:00.000Z) -> "2026-12-24" */
export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Today's date at UTC midnight. */
export function startOfUtcDay(now = new Date()): Date {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}
