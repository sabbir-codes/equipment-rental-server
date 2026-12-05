import { Router } from "express";

import analyticsRoutes from "./analytics.routes.js";
import bookingRoutes from "./booking.routes.js";
import equipmentRoutes from "./equipment.routes.js";
import favoriteRoutes from "./favorite.routes.js";
import paymentRoutes from "./payment.routes.js";
import userRoutes from "./user.routes.js";

const router = Router();

router.use("/equipment", equipmentRoutes);
router.use("/favorites", favoriteRoutes);
router.use("/bookings", bookingRoutes);
router.use("/payments", paymentRoutes);
router.use("/users", userRoutes);
router.use("/analytics", analyticsRoutes);

export default router;
