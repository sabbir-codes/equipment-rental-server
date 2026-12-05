import { Router } from "express";

import { getSessionStatus, postCancelCheckout, postCheckout } from "../controllers/payment.controller.js";
import { verifyRenter, verifyToken } from "../middlewares/auth.js";

// The webhook (POST /api/payments/webhook) is mounted in app.ts with a raw body parser.
const router = Router();

// Customers only
router.post("/checkout", verifyToken, verifyRenter, postCheckout);
router.get("/session/:sessionId", verifyToken, verifyRenter, getSessionStatus);
router.post("/booking/:bookingId/cancel", verifyToken, verifyRenter, postCancelCheckout);

export default router;
