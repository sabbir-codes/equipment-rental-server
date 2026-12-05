import type { ErrorRequestHandler } from "express";

import { isProduction } from "../config/env.js";
import { AppError } from "../utils/app-error.js";

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let statusCode = 500;
  let message = "Internal server error";

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    message = err.message;
  } else if (err?.type === "entity.parse.failed") {
    statusCode = 400;
    message = "Invalid JSON body";
  }

  // Only unexpected errors (bugs) get logged with a stack and, in development, expose it.
  // Intentional AppErrors (incl. 503s) keep the plain { success, message } shape.
  const unexpected = !(err instanceof AppError) && statusCode >= 500;
  if (unexpected) console.error(err);

  res.status(statusCode).json({
    success: false,
    message,
    ...(!isProduction && unexpected && err instanceof Error ? { stack: err.stack } : {}),
  });
};
