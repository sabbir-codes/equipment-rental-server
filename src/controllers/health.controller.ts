import type { RequestHandler } from "express";

import { pingDB } from "../config/db.js";

export const getHealth: RequestHandler = async (_req, res) => {
  const dbConnected = await pingDB();

  res.status(dbConnected ? 200 : 503).json({
    success: dbConnected,
    message: dbConnected ? "Server is healthy" : "Database unavailable",
    data: {
      status: dbConnected ? "ok" : "degraded",
      database: dbConnected ? "connected" : "disconnected",
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  });
};
