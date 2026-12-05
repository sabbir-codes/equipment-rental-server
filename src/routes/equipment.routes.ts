import { Router } from "express";

import {
  getAllEquipmentForAdmin,
  getEquipmentById,
  getEquipmentList,
  getFeaturedEquipment,
  getMyEquipment,
  patchEquipment,
  patchEquipmentStatus,
  postEquipment,
  removeEquipment,
} from "../controllers/equipment.controller.js";
import { requireRole, verifyAdmin, verifyOwner, verifyToken } from "../middlewares/auth.js";
import { verifyEquipmentOwner } from "../middlewares/ownership.js";

const router = Router();

// Public
router.get("/", getEquipmentList);
router.get("/featured", getFeaturedEquipment);

// Owner (static paths before /:id)
router.get("/mine", verifyToken, verifyOwner, getMyEquipment);
router.post("/", verifyToken, verifyOwner, postEquipment);

// Admin
router.get("/admin", verifyToken, verifyAdmin, getAllEquipmentForAdmin);
router.patch("/:id/status", verifyToken, verifyAdmin, patchEquipmentStatus);

// Owner of the item (or admin)
router.patch("/:id", verifyToken, requireRole("owner", "admin"), verifyEquipmentOwner, patchEquipment);
router.delete("/:id", verifyToken, requireRole("owner", "admin"), verifyEquipmentOwner, removeEquipment);

// Private (any signed-in role)
router.get("/:id", verifyToken, getEquipmentById);

export default router;
