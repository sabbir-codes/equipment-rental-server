import type { RequestHandler } from "express";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { ObjectId } from "mongodb";

import { collections } from "../config/collections.js";
import { env } from "../config/env.js";
import type { Role } from "../constants/roles.js";
import type { UserDoc } from "../types/user.js";
import { AppError } from "../utils/app-error.js";

const jwks = createRemoteJWKSet(new URL(env.jwksUrl));
const issuer = new URL(env.jwksUrl).origin;

/**
 * True when the key set couldn't be fetched (as opposed to a bad token):
 * network errors surface as non-JOSE errors, timeouts as ERR_JWKS_TIMEOUT, and
 * non-200 / unparsable JWKS responses as the generic ERR_JOSE_GENERIC.
 * Token problems (bad signature, expired, wrong claims, unknown kid) have specific codes.
 */
export function isJwksUnavailable(error: unknown): boolean {
  if (!(error instanceof errors.JOSEError)) return true;
  return error.code === errors.JWKSTimeout.code || error.code === errors.JOSEError.code;
}

export interface VerifyTokenDeps {
  /** Verifies signature/expiry/issuer/audience and returns the token subject (user id). */
  verifyJwt: (token: string) => Promise<string | undefined>;
  /** Loads the user from the database — the only trusted source of the role. */
  findUserById: (id: string) => Promise<Pick<UserDoc, "_id" | "name" | "email" | "image" | "role"> | null>;
}

/** Factory so the middleware can be unit-tested with fake dependencies. */
export function createVerifyToken({ verifyJwt, findUserById }: VerifyTokenDeps): RequestHandler {
  return async function verifyToken(req, _res, next) {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
    if (!token) return next(new AppError(401, "Authentication required"));

    let userId: string | undefined;
    try {
      userId = await verifyJwt(token);
    } catch (error) {
      if (isJwksUnavailable(error)) {
        console.error("[auth] JWKS unavailable:", (error as Error).message);
        return next(new AppError(503, "Authentication service is temporarily unavailable. Please try again."));
      }
      return next(new AppError(401, "Invalid or expired token"));
    }

    if (!userId || !ObjectId.isValid(userId)) return next(new AppError(401, "Invalid token subject"));

    const user = await findUserById(userId);
    if (!user) return next(new AppError(401, "User no longer exists"));

    // Identity and role come from the database, never from token claims or the request.
    req.user = {
      id: user._id.toHexString(),
      name: user.name,
      email: user.email,
      image: user.image ?? null,
      role: user.role ?? "customer",
    };
    next();
  };
}

/**
 * Verifies the Better Auth JWT (Authorization: Bearer <token>) against the
 * client's JWKS, then loads the user from the database so the role is always current.
 */
export const verifyToken = createVerifyToken({
  verifyJwt: async (token) => (await jwtVerify(token, jwks, { issuer, audience: issuer })).payload.sub,
  findUserById: (id) => collections.users().findOne({ _id: new ObjectId(id) }),
});

/** Authorization by role. Must run after verifyToken (401 if it didn't, 403 for the wrong role). */
export function requireRole(...roles: Role[]): RequestHandler {
  const middleware: RequestHandler = (req, _res, next) => {
    if (!req.user) return next(new AppError(401, "Authentication required"));
    if (!roles.includes(req.user.role)) return next(new AppError(403, "You don't have permission for this action"));
    next();
  };
  // Named for logs and for route-wiring tests.
  Object.defineProperty(middleware, "name", { value: `requireRole(${roles.join("|")})` });
  return middleware;
}

export const verifyRenter = requireRole("customer");
export const verifyOwner = requireRole("owner");
export const verifyAdmin = requireRole("admin");
