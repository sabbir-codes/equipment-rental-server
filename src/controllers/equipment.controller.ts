import type { RequestHandler } from "express";

import {
  createEquipment,
  deleteEquipment,
  getEquipmentDetails,
  listAllEquipmentForAdmin,
  listApprovedEquipment,
  listFeaturedEquipment,
  listOwnerEquipment,
  setEquipmentStatus,
  updateEquipment,
} from "../services/equipment.service.js";
import type { EquipmentDoc } from "../types/equipment.js";
import { toObjectId } from "../utils/object-id.js";
import { parseCreateEquipment, parseStatusUpdate, parseUpdateEquipment } from "../validators/equipment.js";
import { parseAdminEquipmentQuery } from "../validators/admin.js";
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

export const postEquipment: RequestHandler = async (req, res) => {
  const data = await createEquipment(parseCreateEquipment(req.body), req.user!);
  res.status(201).json({ success: true, message: "Equipment submitted for review", data });
};

export const getMyEquipment: RequestHandler = async (req, res) => {
  const data = await listOwnerEquipment(req.user!.id);
  res.json({ success: true, data });
};

/** res.locals.equipment is loaded and ownership-checked by verifyEquipmentOwner. */
export const patchEquipment: RequestHandler = async (req, res) => {
  const data = await updateEquipment(res.locals.equipment as EquipmentDoc, parseUpdateEquipment(req.body));
  res.json({ success: true, message: "Equipment updated", data });
};

export const removeEquipment: RequestHandler = async (_req, res) => {
  await deleteEquipment(res.locals.equipment as EquipmentDoc);
  res.json({ success: true, message: "Equipment deleted", data: null });
};

export const patchEquipmentStatus: RequestHandler = async (req, res) => {
  const data = await setEquipmentStatus(toObjectId(req.params.id), parseStatusUpdate(req.body));
  res.json({ success: true, message: `Equipment ${data.status}`, data });
};

export const getAllEquipmentForAdmin: RequestHandler = async (req, res) => {
  const data = await listAllEquipmentForAdmin(parseAdminEquipmentQuery(req.query as Record<string, unknown>));
  res.json({ success: true, data });
};
