import type { RequestHandler } from "express";

import { getAdminAnalytics, getOwnerAnalytics } from "../services/analytics.service.js";

export const getAdminStats: RequestHandler = async (_req, res) => {
  res.json({ success: true, data: await getAdminAnalytics() });
};

/** Scoped to the authenticated owner — the id comes from the verified token, never the request. */
export const getOwnerStats: RequestHandler = async (req, res) => {
  res.json({ success: true, data: await getOwnerAnalytics(req.user!.id) });
};
