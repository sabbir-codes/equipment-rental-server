import type { RequestHandler } from "express";

import { ensureDatabase } from "../config/bootstrap.js";
import { AppError } from "../utils/app-error.js";

/** Makes sure MongoDB is connected before any route runs (needed on serverless hosts). */
export const requireDatabase: RequestHandler = async (_req, _res, next) => {
  try {
    await ensureDatabase();
    next();
  } catch (error) {
    console.error("MongoDB connection failed:", (error as Error).message);
    next(new AppError(503, "Database unavailable, please try again shortly"));
  }
};
