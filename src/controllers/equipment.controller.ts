import type { RequestHandler } from "express";

import {
  getEquipmentDetails,
  listApprovedEquipment,
  listFeaturedEquipment,
} from "../services/equipment.service.js";
import { toObjectId } from "../utils/object-id.js";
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

export const getEquipmentById: RequestHandler = async (req, res) => {
  const data = await getEquipmentDetails(toObjectId(req.params.id), req.user!);
  res.json({ success: true, data });
};
