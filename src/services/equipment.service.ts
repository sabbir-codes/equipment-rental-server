import type { Filter, ObjectId, Sort } from "mongodb";

import { collections } from "../config/collections.js";
import type { SortOption } from "../constants/equipment.js";
import { equipmentSummaryProjection, toEquipmentDetails, toEquipmentSummary } from "../models/equipment.model.js";
import { canViewEquipment } from "../policies/equipment.policy.js";
import type { EquipmentDoc } from "../types/equipment.js";
import type { AuthUser } from "../types/user.js";
import { AppError } from "../utils/app-error.js";
import { toCents } from "../utils/money.js";
import type { EquipmentListQuery } from "../validators/equipment-query.js";

const sortBy: Record<SortOption, Sort> = {
  newest: { createdAt: -1, _id: -1 },
  price_asc: { rentalPriceCents: 1, _id: 1 },
  price_desc: { rentalPriceCents: -1, _id: -1 },
};

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function buildFilter(q: EquipmentListQuery): Filter<EquipmentDoc> {
  const filter: Filter<EquipmentDoc> = { status: "approved" };

  if (q.search) {
    const pattern = { $regex: escapeRegex(q.search), $options: "i" };
    filter.$or = [{ name: pattern }, { location: pattern }];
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
