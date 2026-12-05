import type { RequestHandler } from "express";

import { addFavorite, listFavorites, removeFavorite } from "../services/favorite.service.js";
import { AppError } from "../utils/app-error.js";
import { toObjectId } from "../utils/object-id.js";

export const getMyFavorites: RequestHandler = async (req, res) => {
  const data = await listFavorites(req.user!.id);
  res.json({ success: true, data });
};

export const postFavorite: RequestHandler = async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const extra = Object.keys(body).filter((k) => k !== "equipmentId");
  if (extra.length) throw new AppError(400, `Unknown field(s): ${extra.join(", ")}`);

  // The owner of the record is always the authenticated customer, never a body field.
  const { created } = await addFavorite(req.user!.id, toObjectId(body.equipmentId, "equipmentId"));
  res
    .status(created ? 201 : 200)
    .json({ success: true, message: created ? "Added to favorites" : "Already in favorites", data: { isFavorite: true } });
};

export const deleteFavorite: RequestHandler = async (req, res) => {
  await removeFavorite(req.user!.id, toObjectId(req.params.equipmentId, "equipmentId"));
  res.json({ success: true, message: "Removed from favorites", data: { isFavorite: false } });
};
