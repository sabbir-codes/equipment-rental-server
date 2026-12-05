import { collections } from "../config/collections.js";
import { fromCents } from "../utils/money.js";

/**
 * Dashboard analytics, computed live from MongoDB (no cached or hardcoded figures).
 *
 * Definitions:
 *   revenue / earnings = sum of payments with status "succeeded" (refunded payments are excluded),
 *                        bucketed by `paidAt`
 *   bookings           = booking documents, bucketed by `createdAt`; cancelled ones are reported separately
 *   completed rentals  = bookings with bookingStatus "completed"
 * Months are calendar months in UTC, the last `MONTHS` including the current one, with empty months filled.
 */
export const MONTHS = 12;

/** First instant of the month `back` months before now (UTC). */
function monthStart(back: number, now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
}

/** ["2026-01", ..., "2026-12"] for the reporting window. */
function monthKeys(now = new Date()): string[] {
  return Array.from({ length: MONTHS }, (_, i) => monthStart(MONTHS - 1 - i, now).toISOString().slice(0, 7));
}

const monthKey = (field: string) => ({ $dateToString: { format: "%Y-%m", date: `$${field}`, timezone: "UTC" } });

function fill<T extends Record<string, number>>(rows: ({ _id: string } & T)[], keys: string[], empty: T) {
  const byMonth = new Map(rows.map((r) => [r._id, r]));
  return keys.map((month) => {
    const { _id: _ignored, ...values } = byMonth.get(month) ?? ({ _id: month, ...empty } as { _id: string } & T);
    return { month, ...(values as unknown as T) };
  });
}

// ---------------------------------------------------------------------------

export async function getAdminAnalytics(now = new Date()) {
  const since = monthStart(MONTHS - 1, now);
  const keys = monthKeys(now);

  const [totalUsers, equipmentByStatus, bookingsByStatus, revenue, monthlyBookings, monthlyRevenue] = await Promise.all([
    collections.users().countDocuments(),
    collections.equipment().aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]).toArray(),
    collections.bookings().aggregate<{ _id: string; n: number }>([{ $group: { _id: "$bookingStatus", n: { $sum: 1 } } }]).toArray(),
    collections
      .payments()
      .aggregate<{ cents: number }>([{ $match: { status: "succeeded" } }, { $group: { _id: null, cents: { $sum: "$amountCents" } } }])
      .toArray(),
    collections
      .bookings()
      .aggregate<{ _id: string; bookings: number; cancelled: number }>([
        { $match: { createdAt: { $gte: since } } },
        {
          $group: {
            _id: monthKey("createdAt"),
            bookings: { $sum: { $cond: [{ $eq: ["$bookingStatus", "cancelled"] }, 0, 1] } },
            cancelled: { $sum: { $cond: [{ $eq: ["$bookingStatus", "cancelled"] }, 1, 0] } },
          },
        },
      ])
      .toArray(),
    collections
      .payments()
      .aggregate<{ _id: string; cents: number }>([
        { $match: { status: "succeeded", paidAt: { $gte: since } } },
        { $group: { _id: monthKey("paidAt"), cents: { $sum: "$amountCents" } } },
      ])
      .toArray(),
  ]);

  const count = (rows: { _id: string; n: number }[], key: string) => rows.find((r) => r._id === key)?.n ?? 0;
  const sum = (rows: { n: number }[]) => rows.reduce((t, r) => t + r.n, 0);

  return {
    totals: {
      users: totalUsers,
      equipment: sum(equipmentByStatus),
      bookings: sum(bookingsByStatus),
      pendingApprovals: count(equipmentByStatus, "pending"),
      completedRentals: count(bookingsByStatus, "completed"),
      revenue: fromCents(revenue[0]?.cents ?? 0),
    },
    bookingsByStatus: Object.fromEntries(bookingsByStatus.map((r) => [r._id, r.n])),
    monthly: fill(monthlyBookings, keys, { bookings: 0, cancelled: 0 }).map((m) => ({
      ...m,
      revenue: fromCents(monthlyRevenue.find((r) => r._id === m.month)?.cents ?? 0),
    })),
  };
}

// ---------------------------------------------------------------------------

/** Every figure is filtered by `ownerId` — an owner never sees another owner's data. */
export async function getOwnerAnalytics(ownerId: string, now = new Date()) {
  const since = monthStart(MONTHS - 1, now);
  const keys = monthKeys(now);

  const [equipmentByStatus, completedRentals, activeRentals, earnings, monthlyEarnings] = await Promise.all([
    collections
      .equipment()
      .aggregate<{ _id: string; n: number }>([{ $match: { ownerId } }, { $group: { _id: "$status", n: { $sum: 1 } } }])
      .toArray(),
    collections.bookings().countDocuments({ ownerId, bookingStatus: "completed" }),
    collections.bookings().countDocuments({ ownerId, bookingStatus: { $in: ["confirmed", "active"] } }),
    collections
      .payments()
      .aggregate<{ cents: number }>([{ $match: { ownerId, status: "succeeded" } }, { $group: { _id: null, cents: { $sum: "$amountCents" } } }])
      .toArray(),
    collections
      .payments()
      .aggregate<{ _id: string; earnings: number; rentals: number }>([
        { $match: { ownerId, status: "succeeded", paidAt: { $gte: since } } },
        { $group: { _id: monthKey("paidAt"), earnings: { $sum: "$amountCents" }, rentals: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  const count = (key: string) => equipmentByStatus.find((r) => r._id === key)?.n ?? 0;

  return {
    totals: {
      listedEquipment: equipmentByStatus.reduce((t, r) => t + r.n, 0),
      approvedEquipment: count("approved"),
      pendingEquipment: count("pending"),
      completedRentals,
      activeRentals,
      earnings: fromCents(earnings[0]?.cents ?? 0),
    },
    monthly: fill(monthlyEarnings, keys, { earnings: 0, rentals: 0 }).map((m) => ({ ...m, earnings: fromCents(m.earnings) })),
  };
}
