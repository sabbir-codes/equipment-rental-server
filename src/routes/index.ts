import { Router } from "express";

import bookingRoutes from "./booking.routes.js";
import equipmentRoutes from "./equipment.routes.js";
import favoriteRoutes from "./favorite.routes.js";

const router = Router();

router.use("/equipment", equipmentRoutes);
router.use("/favorites", favoriteRoutes);
router.use("/bookings", bookingRoutes);

export default router;
