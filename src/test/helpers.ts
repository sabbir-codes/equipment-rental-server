import type { Request, RequestHandler, Response } from "express";
import { ObjectId } from "mongodb";

import type { Role } from "../constants/roles.js";
import type { AuthUser } from "../types/user.js";
import { AppError } from "../utils/app-error.js";

export interface MiddlewareResult {
  /** true when next() was called without an error */
  passed: boolean;
  status?: number;
  message?: string;
  req: Request;
  res: Response;
}

/** Runs one middleware with a fake req/res and reports what it passed to next(). */
export async function run(
  middleware: RequestHandler,
  req: Partial<Request> = {},
): Promise<MiddlewareResult> {
  const fullReq = { headers: {}, params: {}, ...req } as Request;
  const res = { locals: {} } as Response;
  let error: unknown;
  let called = false;
  try {
    await middleware(fullReq, res, (err?: unknown) => {
      called = true;
      error = err;
    });
  } catch (thrown) {
    // Express 5 forwards rejected async middleware to next(err); mirror that.
    called = true;
    error = thrown;
  }
  if (!called) throw new Error("middleware neither called next() nor responded");
  if (error === undefined) return { passed: true, req: fullReq, res };
  if (!(error instanceof AppError)) throw error;
  return { passed: false, status: error.statusCode, message: error.message, req: fullReq, res };
}

export function makeUser(role: Role, id = new ObjectId().toHexString()): AuthUser {
  return { id, name: `Test ${role}`, email: `${role}@test.dev`, image: null, role };
}

export const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });
