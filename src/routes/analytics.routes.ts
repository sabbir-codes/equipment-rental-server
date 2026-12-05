import { Router } from "express";

import { getAdminStats, getOwnerStats } from "../controllers/analytics.controller.js";
import { verifyAdmin, verifyOwner, verifyToken } from "../middlewares/auth.js";

const router = Router();

router.get("/admin", verifyToken, verifyAdmin, getAdminStats);
router.get("/owner", verifyToken, verifyOwner, getOwnerStats);

export default router;
