import type { Filter, ObjectId, Sort } from "mongodb";

import { collections } from "../config/collections.js";
import { RESERVING_BOOKING_STATUSES } from "../constants/booking.js";
import { CATEGORIES, CATEGORY_LABELS, type Category, type SortOption } from "../constants/equipment.js";
import {
  equipmentSummaryProjection,
  newEquipmentDoc,
  toEquipmentDetails,
  toEquipmentSummary,
  type NewEquipmentInput,
} from "../models/equipment.model.js";
import { canViewEquipment } from "../policies/equipment.policy.js";
import type { EquipmentDoc } from "../types/equipment.js";
import type { AuthUser } from "../types/user.js";
import { AppError } from "../utils/app-error.js";
import { startOfUtcDay } from "../utils/dates.js";
import { fromCents, toCents } from "../utils/money.js";
import type { AdminEquipmentQuery } from "../validators/admin.js";
import type { StatusUpdate } from "../validators/equipment.js";
import type { EquipmentListQuery } from "../validators/equipment-query.js";

const sortBy: Record<SortOption, Sort> = {
  newest: { createdAt: -1, _id: -1 },
  price_asc: { rentalPriceCents: 1, _id: 1 },
  price_desc: { rentalPriceCents: -1, _id: -1 },
};

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Category slugs whose slug or display name contains the search text ("photo" -> photography). */
export function categoriesMatching(search: string): Category[] {
  const needle = search.trim().toLowerCase();
  if (!needle) return [];
  return CATEGORIES.filter((slug) => slug.includes(needle) || CATEGORY_LABELS[slug].toLowerCase().includes(needle));
}

/** Public catalogue filter. Exported for unit tests. */
export function buildFilter(q: EquipmentListQuery): Filter<EquipmentDoc> {
  const filter: Filter<EquipmentDoc> = { status: "approved" };

  // Search matches title, location, or category (by slug or display name).
  if (q.search) {
    const pattern = { $regex: escapeRegex(q.search), $options: "i" };
    const categories = categoriesMatching(q.search);
    filter.$or = [{ name: pattern }, { location: pattern }, ...(categories.length ? [{ category: { $in: categories } }] : [])];
  }
  if (q.category) filter.category = q.category;
  if (q.rentalType) filter.rentalType = q.rentalType;
  if (q.availability === "available") filter.availableQuantity = { $gt: 0 };
  if (q.availability === "unavailable") filter.availableQuantity = { $lte: 0 };
  // Query prices are decimal units; stored prices are cents.
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    filter.rentalPriceCents = {
      ...(q.minPrice !== undefined && { $gte: toCents(q.minPrice) }),
      ...(q.maxPrice !== undefined && { $lte: toCents(q.maxPrice) }),
    };
  }
  return filter;
}

export async function listApprovedEquipment(q: EquipmentListQuery) {
  const filter = buildFilter(q);
  const skip = (q.page - 1) * q.limit;

  const [docs, total] = await Promise.all([
    collections
      .equipment()
      .find(filter, { projection: equipmentSummaryProjection })
      .sort(sortBy[q.sort])
      .skip(skip)
      .limit(q.limit)
      .toArray(),
    collections.equipment().countDocuments(filter),
  ]);

  return {
    items: docs.map(toEquipmentSummary),
    meta: { page: q.page, limit: q.limit, total, totalPages: Math.max(1, Math.ceil(total / q.limit)) },
  };
}

/**
 * Full details for one item. Non-approved items are only visible to their owner or an admin;
 * everyone else gets a 404 so pending listings aren't discoverable.
 */
export async function getEquipmentDetails(id: ObjectId, user: AuthUser) {
  const doc = await collections.equipment().findOne({ _id: id });
  if (!doc || !canViewEquipment(user, doc)) {
    throw new AppError(404, "Equipment not found");
  }

  const isFavorite =
    user.role === "customer" &&
    (await collections.favorites().countDocuments({ userId: user.id, equipmentId: id }, { limit: 1 })) > 0;

  return toEquipmentDetails(doc, { isFavorite });
}

export async function listFeaturedEquipment() {
  const docs = await collections
    .equipment()
    .find({ status: "approved" }, { projection: equipmentSummaryProjection })
    .sort({ createdAt: -1, _id: -1 })
    .limit(6)
    .toArray();
  return docs.map(toEquipmentSummary);
}

// ---------------------------------------------------------------------------
// Owner / admin management
// ---------------------------------------------------------------------------

/** Owner creates a listing. Status is always "pending"; owner comes from the verified user. */
export async function createEquipment(input: NewEquipmentInput, user: AuthUser) {
  const doc = newEquipmentDoc(input, user);
  await collections.equipment().insertOne(doc);
  return toEquipmentDetails(doc, { isFavorite: false });
}

/** "My Equipment" table: every listing the owner has, any status, newest first. */
export async function listOwnerEquipment(ownerId: string) {
  const docs = await collections
    .equipment()
    .find({ ownerId })
    .sort({ createdAt: -1, _id: -1 })
    .toArray();
  return docs.map((doc) => ({
    ...toEquipmentSummary(doc),
    status: doc.status,
    rejectionReason: doc.rejectionReason ?? null,
    updatedAt: doc.updatedAt,
  }));
}

/** Applies validated owner edits. Ownership was checked by verifyEquipmentOwner. Status is never touched. */
export async function updateEquipment(existing: EquipmentDoc, changes: Partial<NewEquipmentInput>) {
  const { rentalPrice, ...rest } = changes;
  const set: Partial<EquipmentDoc> = { ...rest, updatedAt: new Date() };
  if (rentalPrice !== undefined) set.rentalPriceCents = toCents(rentalPrice);

  const updated = await collections
    .equipment()
    .findOneAndUpdate({ _id: existing._id }, { $set: set }, { returnDocument: "after" });
  if (!updated) throw new AppError(404, "Equipment not found");
  return toEquipmentDetails(updated, { isFavorite: false });
}

/**
 * Deletes a listing and its favorites. Refused while paid bookings still hold
 * units for today or a future date, so renters aren't left with orphaned rentals.
 */
export async function deleteEquipment(existing: EquipmentDoc) {
  const activeBookings = await collections.bookings().countDocuments(
    {
      equipmentId: existing._id,
      bookingStatus: { $in: RESERVING_BOOKING_STATUSES },
      endDate: { $gte: startOfUtcDay() },
    },
    { limit: 1 },
  );
  if (activeBookings > 0) {
    throw new AppError(409, "This equipment has upcoming or active rentals and can't be deleted yet");
  }

  await collections.equipment().deleteOne({ _id: existing._id });
  await collections.favorites().deleteMany({ equipmentId: existing._id });
}

/** Admin moderation: approve or reject (with an optional reason). */
export async function setEquipmentStatus(id: ObjectId, { status, reason }: StatusUpdate) {
  const updated = await collections
    .equipment()
    .findOneAndUpdate(
      { _id: id },
      { $set: { status, rejectionReason: reason, updatedAt: new Date() } },
      { returnDocument: "after" },
    );
  if (!updated) throw new AppError(404, "Equipment not found");
  return {
    _id: updated._id.toHexString(),
    name: updated.name,
    status: updated.status,
    rejectionReason: updated.rejectionReason ?? null,
    rentalPrice: fromCents(updated.rentalPriceCents),
    updatedAt: updated.updatedAt,
  };
}

/** Admin "All Equipment": every status, with owner, searchable and filterable. */
export async function listAllEquipmentForAdmin(q: AdminEquipmentQuery) {
  const filter: Filter<EquipmentDoc> = {};
  if (q.status) filter.status = q.status;
  if (q.search) {
    const pattern = { $regex: escapeRegex(q.search), $options: "i" };
    filter.$or = [{ name: pattern }, { location: pattern }, { "owner.name": pattern }, { "owner.email": pattern }];
  }
  const [docs, total, counts] = await Promise.all([
    collections
      .equipment()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .toArray(),
    collections.equipment().countDocuments(filter),
    collections
      .equipment()
      .aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }])
      .toArray(),
  ]);
  return {
    items: docs.map((doc) => ({
      ...toEquipmentSummary(doc),
      status: doc.status,
      rejectionReason: doc.rejectionReason ?? null,
      owner: { id: doc.ownerId, ...doc.owner },
      updatedAt: doc.updatedAt,
    })),
    counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) as Partial<Record<EquipmentDoc["status"], number>>,
    meta: { page: q.page, limit: q.limit, total, totalPages: Math.max(1, Math.ceil(total / q.limit)) },
  };
}
