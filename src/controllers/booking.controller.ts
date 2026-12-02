import type { RequestHandler } from "express";

import { quoteBooking } from "../services/booking.service.js";
import { parseQuoteInput } from "../validators/booking.js";

/** Price + availability check before payment. Does not create a booking. */
export const postBookingQuote: RequestHandler = async (req, res) => {
  const data = await quoteBooking(parseQuoteInput(req.body));
  res.json({ success: true, data });
};
