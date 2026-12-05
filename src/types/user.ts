import type { ObjectId } from "mongodb";

import type { Role } from "../constants/roles.js";

/** Document shape of Better Auth's `user` collection (owned by the Next.js app). */
export interface UserDoc {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string | null;
  role?: Role | null;
  phone?: string | null;
  address?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Authenticated user attached to the request by verifyToken. */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role: Role;
}
