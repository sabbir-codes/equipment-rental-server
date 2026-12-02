import type { RequestHandler } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";

import { collections } from "../config/collections.js";
import { env } from "../config/env.js";
import type { Role } from "../constants/roles.js";
import { AppError } from "../utils/app-error.js";

const jwks = createRemoteJWKSet(new URL(env.jwksUrl));
const issuer = new URL(env.jwksUrl).origin;

/**
 * Verifies the Better Auth JWT (Authorization: Bearer <token>) against the
 * client's JWKS, then loads the user from the database so the role is always current.
 */
export const verifyToken: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) return next(new AppError(401, "Authentication required"));

  let userId: string | undefined;
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer, audience: issuer });
    userId = payload.sub;
  } catch {
    return next(new AppError(401, "Invalid or expired token"));
  }

  if (!userId || !ObjectId.isValid(userId)) return next(new AppError(401, "Invalid token subject"));

  const user = await collections.users().findOne({ _id: new ObjectId(userId) });
  if (!user) return next(new AppError(401, "User no longer exists"));

  req.user = {
    id: user._id.toHexString(),
    name: user.name,
    email: user.email,
    image: user.image ?? null,
    role: user.role ?? "customer",
  };
  next();
};

/** Must run after verifyToken. */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(new AppError(401, "Authentication required"));
    if (!roles.includes(req.user.role)) return next(new AppError(403, "You don't have permission for this action"));
    next();
  };

export const verifyRenter = requireRole("customer");
export const verifyOwner = requireRole("owner");
export const verifyAdmin = requireRole("admin");
