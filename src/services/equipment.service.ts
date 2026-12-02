import type { Filter, Sort } from "mongodb";

import { collections } from "../config/collections.js";
import type { SortOption } from "../constants/equipment.js";
import type { EquipmentDoc } from "../types/equipment.js";
import type { EquipmentListQuery } from "../validators/equipment-query.js";

/** Fields needed by equipment cards. */
const summaryProjection = {
  name: 1,
  image: 1,
  category: 1,
  rentalPrice: 1,
  rentalType: 1,
  location: 1,
  availableQuantity: 1,
  createdAt: 1,
} as const;

const sortBy: Record<SortOption, Sort> = {
  newest: { createdAt: -1, _id: -1 },
  price_asc: { rentalPrice: 1, _id: 1 },
  price_desc: { rentalPrice: -1, _id: -1 },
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
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    filter.rentalPrice = {
      ...(q.minPrice !== undefined && { $gte: q.minPrice }),
      ...(q.maxPrice !== undefined && { $lte: q.maxPrice }),
    };
  }
  return filter;
}

export async function listApprovedEquipment(q: EquipmentListQuery) {
  const filter = buildFilter(q);
  const skip = (q.page - 1) * q.limit;

  const [items, total] = await Promise.all([
    collections
      .equipment()
      .find(filter, { projection: summaryProjection })
      .sort(sortBy[q.sort])
      .skip(skip)
      .limit(q.limit)
      .toArray(),
    collections.equipment().countDocuments(filter),
  ]);

  return {
    items,
    meta: { page: q.page, limit: q.limit, total, totalPages: Math.max(1, Math.ceil(total / q.limit)) },
  };
}

export function listFeaturedEquipment() {
  return collections
    .equipment()
    .find({ status: "approved" }, { projection: summaryProjection })
    .sort({ createdAt: -1, _id: -1 })
    .limit(6)
    .toArray();
}
