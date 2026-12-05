import type { ObjectId } from "mongodb";

import { collections } from "../config/collections.js";
import { equipmentSummaryProjection, toEquipmentSummary } from "../models/equipment.model.js";
import type { EquipmentDoc } from "../types/equipment.js";
import { AppError } from "../utils/app-error.js";

type FavoriteRow = { favoritedAt: Date; equipment: EquipmentDoc };

export async function listFavorites(userId: string) {
  const rows = await collections
    .favorites()
    .aggregate<FavoriteRow>([
      { $match: { userId } },
      { $sort: { createdAt: -1 } },
      { $lookup: { from: "equipment", localField: "equipmentId", foreignField: "_id", as: "equipment" } },
      { $unwind: "$equipment" },
      { $project: { _id: 0, favoritedAt: "$createdAt", equipment: { ...equipmentSummaryProjection, _id: 1, status: 1 } } },
    ])
    .toArray();

  return rows.map(({ favoritedAt, equipment }) => ({
    favoritedAt,
    equipment: { ...toEquipmentSummary(equipment), status: equipment.status },
  }));
}

/**
 * Idempotent add. Returns whether a new record was created.
 * The unique (userId, equipmentId) index guarantees one record per customer and item,
 * even when two requests race (the loser's E11000 is treated as "already exists").
 */
export async function addFavorite(userId: string, equipmentId: ObjectId): Promise<{ created: boolean }> {
  const exists = await collections.equipment().countDocuments({ _id: equipmentId, status: "approved" }, { limit: 1 });
  if (!exists) throw new AppError(404, "Equipment not found");

  try {
    const result = await collections
      .favorites()
      .updateOne(
        { userId, equipmentId },
        { $setOnInsert: { userId, equipmentId, createdAt: new Date() } },
        { upsert: true },
      );
    return { created: result.upsertedCount === 1 };
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return { created: false };
    throw error;
  }
}

/**
 * Deletes only the caller's own record (scoped by userId). A record that doesn't exist
 * or belongs to someone else is indistinguishable: 404 either way.
 */
export async function removeFavorite(userId: string, equipmentId: ObjectId) {
  const { deletedCount } = await collections.favorites().deleteOne({ userId, equipmentId });
  if (deletedCount === 0) throw new AppError(404, "Favorite not found");
}
