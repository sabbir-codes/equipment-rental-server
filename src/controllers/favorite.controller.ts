import type { RequestHandler } from "express";

import { addFavorite, listFavorites, removeFavorite } from "../services/favorite.service.js";
import { toObjectId } from "../utils/object-id.js";

export const getMyFavorites: RequestHandler = async (req, res) => {
  const data = await listFavorites(req.user!.id);
  res.json({ success: true, data });
};

export const postFavorite: RequestHandler = async (req, res) => {
  const equipmentId = toObjectId((req.body as { equipmentId?: unknown })?.equipmentId, "equipmentId");
  await addFavorite(req.user!.id, equipmentId);
  res.status(201).json({ success: true, message: "Added to favorites", data: { isFavorite: true } });
};

export const deleteFavorite: RequestHandler = async (req, res) => {
  await removeFavorite(req.user!.id, toObjectId(req.params.equipmentId, "equipmentId"));
  res.json({ success: true, message: "Removed from favorites", data: { isFavorite: false } });
};
