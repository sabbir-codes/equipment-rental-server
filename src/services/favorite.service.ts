import type { ObjectId } from "mongodb";

import { collections } from "../config/collections.js";
import { AppError } from "../utils/app-error.js";

export async function listFavorites(userId: string) {
  return collections
    .favorites()
    .aggregate([
      { $match: { userId } },
      { $sort: { createdAt: -1 } },
      { $lookup: { from: "equipment", localField: "equipmentId", foreignField: "_id", as: "equipment" } },
      { $unwind: "$equipment" },
      {
        $project: {
          _id: 0,
          favoritedAt: "$createdAt",
          equipment: {
            _id: 1, name: 1, image: 1, category: 1, rentalPrice: 1,
            rentalType: 1, location: 1, availableQuantity: 1, status: 1,
          },
        },
      },
    ])
    .toArray();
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
