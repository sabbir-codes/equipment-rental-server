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

export async function addFavorite(userId: string, equipmentId: ObjectId) {
  const exists = await collections.equipment().countDocuments({ _id: equipmentId, status: "approved" }, { limit: 1 });
  if (!exists) throw new AppError(404, "Equipment not found");

  // Upsert keeps this idempotent (double clicks, retries).
  await collections
    .favorites()
    .updateOne(
      { userId, equipmentId },
      { $setOnInsert: { userId, equipmentId, createdAt: new Date() } },
      { upsert: true },
    );
}

export async function removeFavorite(userId: string, equipmentId: ObjectId) {
  await collections.favorites().deleteOne({ userId, equipmentId });
}
