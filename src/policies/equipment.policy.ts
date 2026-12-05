import type { EquipmentDoc } from "../types/equipment.js";
import type { AuthUser } from "../types/user.js";

type EquipmentAccess = Pick<EquipmentDoc, "status" | "ownerId">;

/** The listing's owner (by verified user id). */
export const isEquipmentOwner = (user: AuthUser, equipment: EquipmentAccess) => equipment.ownerId === user.id;

/** Approved items are visible to any signed-in user; pending/rejected only to their owner or an admin. */
export function canViewEquipment(user: AuthUser, equipment: EquipmentAccess): boolean {
  return equipment.status === "approved" || user.role === "admin" || isEquipmentOwner(user, equipment);
}

/** Update/delete: an owner may manage only their own listings; admins may manage any. */
export function canManageEquipment(user: AuthUser, equipment: EquipmentAccess): boolean {
  if (user.role === "admin") return true;
  return user.role === "owner" && isEquipmentOwner(user, equipment);
}
