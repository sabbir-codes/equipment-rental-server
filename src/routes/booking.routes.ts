import { Router } from "express";

import {
  getAllBookings,
  getMyBookings,
  getOwnerBookings,
  patchBookingStatus,
  postBooking,
  postBookingQuote,
} from "../controllers/booking.controller.js";
import { verifyAdmin, verifyOwner, verifyRenter, verifyToken } from "../middlewares/auth.js";

const router = Router();

// Customer
router.post("/quote", verifyToken, verifyRenter, postBookingQuote);
router.post("/", verifyToken, verifyRenter, postBooking);
router.get("/my", verifyToken, verifyRenter, getMyBookings);

// Owner
router.get("/owner", verifyToken, verifyOwner, getOwnerBookings);

// Admin
router.get("/", verifyToken, verifyAdmin, getAllBookings);
router.patch("/:id/status", verifyToken, verifyAdmin, patchBookingStatus);

export default router;
