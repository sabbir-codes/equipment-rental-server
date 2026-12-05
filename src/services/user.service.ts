import { ObjectId, type Filter } from "mongodb";

import { collections } from "../config/collections.js";
import type { Role } from "../constants/roles.js";
import type { UserDoc } from "../types/user.js";
import { AppError } from "../utils/app-error.js";
import { toObjectId } from "../utils/object-id.js";
import type { UserListQuery } from "../validators/admin.js";

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toUserView = (u: UserDoc) => ({
  id: u._id.toHexString(),
  name: u.name,
  email: u.email,
  image: u.image ?? null,
  role: u.role ?? "customer",
  phone: u.phone ?? null,
  createdAt: u.createdAt,
});

/** Admin "All Users": search by name/email, filter by role, newest first. */
export async function listUsers(q: UserListQuery) {
  const filter: Filter<UserDoc> = {};
  if (q.search) {
    const pattern = { $regex: escapeRegex(q.search), $options: "i" };
    filter.$or = [{ name: pattern }, { email: pattern }];
  }
  // Users created before roles existed have no role field: they are customers.
  if (q.role) filter.role = q.role === "customer" ? { $in: ["customer", null] } : q.role;

  const [docs, total] = await Promise.all([
    collections
      .users()
      .find(filter, { projection: { name: 1, email: 1, image: 1, role: 1, phone: 1, createdAt: 1 } })
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .toArray(),
    collections.users().countDocuments(filter),
  ]);
  return {
    items: docs.map(toUserView),
    meta: { page: q.page, limit: q.limit, total, totalPages: Math.max(1, Math.ceil(total / q.limit)) },
  };
}

/**
 * Changes a user's role. The API reads roles from the database on every request,
 * so the change is enforced immediately. Admins can't demote themselves (no lock-out).
 */
export async function setUserRole(adminId: string, userIdParam: string, role: Role) {
  const userId = toObjectId(userIdParam, "userId");
  if (userId.equals(new ObjectId(adminId)) && role !== "admin") {
    throw new AppError(400, "You can't remove your own admin role");
  }
  const updated = await collections
    .users()
    .findOneAndUpdate({ _id: userId }, { $set: { role, updatedAt: new Date() } }, { returnDocument: "after" });
  if (!updated) throw new AppError(404, "User not found");
  return toUserView(updated);
}
