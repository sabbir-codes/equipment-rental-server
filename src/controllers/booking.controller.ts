import type { RequestHandler } from "express";

import { toBookingView } from "../models/booking.model.js";
import {
  createBooking,
  listAllBookings,
  listCustomerBookings,
  listOwnerBookings,
  quoteBooking,
} from "../services/booking.service.js";
import { adminSetBookingStatus } from "../services/payment.service.js";
import { parseBookingStatusUpdate } from "../validators/admin.js";
import { parseBookingListQuery, parseCreateBooking, parseQuoteInput } from "../validators/booking.js";

/** Price + availability check before payment. Does not create a booking. */
export const postBookingQuote: RequestHandler = async (req, res) => {
  const data = await quoteBooking(parseQuoteInput(req.body));
  res.json({ success: true, data });
};

/** Customer identity comes from the token; amount is calculated on the server. */
export const postBooking: RequestHandler = async (req, res) => {
  const booking = await createBooking(parseCreateBooking(req.body), req.user!);
  res.status(201).json({ success: true, message: "Booking created — complete payment to confirm it", data: toBookingView(booking) });
};

export const getMyBookings: RequestHandler = async (req, res) => {
  const data = await listCustomerBookings(req.user!.id, parseBookingListQuery(req.query as Record<string, unknown>));
  res.json({ success: true, data });
};

export const getOwnerBookings: RequestHandler = async (req, res) => {
  const data = await listOwnerBookings(req.user!.id, parseBookingListQuery(req.query as Record<string, unknown>));
  res.json({ success: true, data });
};

export const getAllBookings: RequestHandler = async (req, res) => {
  const data = await listAllBookings(parseBookingListQuery(req.query as Record<string, unknown>));
  res.json({ success: true, data });
};

/** Admin: move a booking to active/completed, or cancel it (refunds paid bookings). */
export const patchBookingStatus: RequestHandler = async (req, res) => {
  const data = await adminSetBookingStatus(String(req.params.id), parseBookingStatusUpdate(req.body));
  res.json({ success: true, message: `Booking ${data.bookingStatus}`, data });
};
