import { Router } from "express";

import {
  getEquipmentById,
  getEquipmentList,
  getFeaturedEquipment,
} from "../controllers/equipment.controller.js";
import { verifyToken } from "../middlewares/auth.js";

const router = Router();

// Public
router.get("/", getEquipmentList);
router.get("/featured", getFeaturedEquipment);

// Private (any signed-in role)
router.get("/:id", verifyToken, getEquipmentById);

export default router;
