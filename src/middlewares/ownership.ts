import type { RequestHandler } from "express";
import type { ObjectId } from "mongodb";

import { collections } from "../config/collections.js";
import { canManageEquipment } from "../policies/equipment.policy.js";
import type { EquipmentDoc } from "../types/equipment.js";
import { AppError } from "../utils/app-error.js";
import { toObjectId } from "../utils/object-id.js";

export interface VerifyEquipmentOwnerDeps {
  findEquipment: (id: ObjectId) => Promise<EquipmentDoc | null>;
}

/**
 * For routes that modify a single item (`/:id`). Must run after verifyToken.
 * 404 if the item doesn't exist, 403 unless the caller owns it (or is an admin).
 * The loaded document is exposed as `res.locals.equipment` so handlers don't refetch it.
 */
export function createVerifyEquipmentOwner({ findEquipment }: VerifyEquipmentOwnerDeps): RequestHandler {
  return async function verifyEquipmentOwner(req, res, next) {
    if (!req.user) return next(new AppError(401, "Authentication required"));

    const equipment = await findEquipment(toObjectId(req.params.id));
    if (!equipment) return next(new AppError(404, "Equipment not found"));
    if (!canManageEquipment(req.user, equipment)) {
      return next(new AppError(403, "You can only manage your own equipment"));
    }

    res.locals.equipment = equipment;
    next();
  };
}

export const verifyEquipmentOwner = createVerifyEquipmentOwner({
  findEquipment: (id) => collections.equipment().findOne({ _id: id }),
});
