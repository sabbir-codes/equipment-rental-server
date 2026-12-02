import type { BookingDoc, FavoriteDoc } from "../types/booking.js";
import type { EquipmentDoc } from "../types/equipment.js";
import type { UserDoc } from "../types/user.js";
import { getDB } from "./db.js";

export const collections = {
  equipment: () => getDB().collection<EquipmentDoc>("equipment"),
  /** Better Auth's user collection — read-only from this server except for role changes. */
  users: () => getDB().collection<UserDoc>("user"),
  favorites: () => getDB().collection<FavoriteDoc>("favorites"),
  bookings: () => getDB().collection<BookingDoc>("bookings"),
};

/** Idempotent; safe to run on every start. */
export async function ensureIndexes() {
  await Promise.all([
    collections.favorites().createIndex({ userId: 1, equipmentId: 1 }, { unique: true }),
    collections.bookings().createIndex({ equipmentId: 1, startDate: 1, endDate: 1 }),
    collections.equipment().createIndex({ status: 1, createdAt: -1 }),
  ]);
}
