import { Router } from "express";

import { getEquipmentList, getFeaturedEquipment } from "../controllers/equipment.controller.js";

const router = Router();

// Public
router.get("/", getEquipmentList);
router.get("/featured", getFeaturedEquipment);

export default router;
