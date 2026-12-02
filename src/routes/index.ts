import { Router } from "express";

import equipmentRoutes from "./equipment.routes.js";

const router = Router();

router.use("/equipment", equipmentRoutes);

export default router;
