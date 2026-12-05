import type { BookingDoc, FavoriteDoc, PaymentDoc } from "../types/booking.js";
import type { EquipmentDoc } from "../types/equipment.js";
import type { UserDoc } from "../types/user.js";
import { getDB } from "./db.js";

/**
 * Collection accessors. `user` is Better Auth's collection (created/owned by the Next.js app);
 * this server reads it for verified identity/role and only writes `role` (admin changes).
 */
export const collections = {
  users: () => getDB().collection<UserDoc>("user"),
  equipment: () => getDB().collection<EquipmentDoc>("equipment"),
  bookings: () => getDB().collection<BookingDoc>("bookings"),
  favorites: () => getDB().collection<FavoriteDoc>("favorites"),
  payments: () => getDB().collection<PaymentDoc>("payments"),
};

/** Indexes from earlier versions that newer ones replace. Dropped if present. */
const LEGACY_INDEXES = [{ collection: "bookings", name: "equipmentId_1_startDate_1_endDate_1" }] as const;

async function dropLegacyIndexes() {
  for (const { collection, name } of LEGACY_INDEXES) {
    await getDB()
      .collection(collection)
      .dropIndex(name)
      .catch(() => undefined); // already gone or collection missing
  }
}

/** Index definitions, grouped by the query each one serves. Idempotent; runs on every start. */
export async function ensureIndexes() {
  await dropLegacyIndexes();
  await Promise.all([
    // users — admin "All Users" (filter by role, newest first). Email uniqueness is Better Auth's.
    collections.users().createIndexes([
      { key: { role: 1, createdAt: -1 } },
      { key: { createdAt: -1 } },
    ]),

    // equipment — public catalogue (approved + sort), category filter, owner dashboard, admin queue
    collections.equipment().createIndexes([
      { key: { status: 1, createdAt: -1 } },
      { key: { status: 1, rentalPriceCents: 1 } },
      { key: { status: 1, category: 1, createdAt: -1 } },
      { key: { ownerId: 1, createdAt: -1 } },
    ]),

    // bookings — My Rentals, owner rentals, availability overlap check, cron completion, admin list
    collections.bookings().createIndexes([
      { key: { customerId: 1, createdAt: -1 } },
      { key: { ownerId: 1, createdAt: -1 } },
      { key: { equipmentId: 1, bookingStatus: 1, startDate: 1, endDate: 1 } },
      { key: { bookingStatus: 1, endDate: 1 } },
      { key: { createdAt: -1 } },
      {
        key: { stripeSessionId: 1 },
        unique: true,
        partialFilterExpression: { stripeSessionId: { $type: "string" } },
      },
    ]),

    // favorites — one per customer+item; customer's list newest first
    collections.favorites().createIndexes([
      { key: { userId: 1, equipmentId: 1 }, unique: true },
      { key: { userId: 1, createdAt: -1 } },
    ]),

    // payments — idempotent webhook writes, booking lookup, revenue/earnings by month
    collections.payments().createIndexes([
      { key: { stripeSessionId: 1 }, unique: true },
      {
        key: { stripePaymentIntentId: 1 },
        unique: true,
        partialFilterExpression: { stripePaymentIntentId: { $type: "string" } },
      },
      { key: { bookingId: 1 } },
      { key: { status: 1, paidAt: -1 } },
      { key: { ownerId: 1, status: 1, paidAt: -1 } },
      { key: { customerId: 1, createdAt: -1 } },
    ]),
  ]);
}
