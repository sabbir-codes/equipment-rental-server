import { Router } from "express";

import { postBookingQuote } from "../controllers/booking.controller.js";
import { verifyRenter, verifyToken } from "../middlewares/auth.js";

const router = Router();

// Customers only
router.post("/quote", verifyToken, verifyRenter, postBookingQuote);

export default router;
