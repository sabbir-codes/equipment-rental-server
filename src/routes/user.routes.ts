import { Router } from "express";

import { getUsers, patchUserRole } from "../controllers/user.controller.js";
import { verifyAdmin, verifyToken } from "../middlewares/auth.js";

const router = Router();

// Admin only
router.use(verifyToken, verifyAdmin);
router.get("/", getUsers);
router.patch("/:id/role", patchUserRole);

export default router;
