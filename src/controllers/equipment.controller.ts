import type { RequestHandler } from "express";

import { listApprovedEquipment, listFeaturedEquipment } from "../services/equipment.service.js";
import { parseEquipmentQuery } from "../validators/equipment-query.js";

export const getEquipmentList: RequestHandler = async (req, res) => {
  const query = parseEquipmentQuery(req.query as Record<string, unknown>);
  const data = await listApprovedEquipment(query);
  res.json({ success: true, data });
};

export const getFeaturedEquipment: RequestHandler = async (_req, res) => {
  const data = await listFeaturedEquipment();
  res.json({ success: true, data });
};
