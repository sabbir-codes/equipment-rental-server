import cors from "cors";
import express from "express";

import { env } from "./config/env.js";
import { stripeWebhook } from "./controllers/payment.controller.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { notFound } from "./middlewares/not-found.js";
import { requireDatabase } from "./middlewares/require-database.js";
import healthRoutes from "./routes/health.routes.js";
import apiRoutes from "./routes/index.js";

const app = express();

app.disable("x-powered-by");
app.use(cors({ origin: env.clientUrls, credentials: true }));
// Connect lazily so the app also works as a Vercel Function (this file is the Vercel entrypoint).
app.use(requireDatabase);
// Stripe webhook needs the exact raw bytes for signature verification, so it is
// mounted before express.json().
app.post("/api/payments/webhook", express.raw({ type: "application/json", limit: "1mb" }), stripeWebhook);
app.use(express.json({ limit: "1mb" }));

app.get("/", (_req, res) => {
  res.json({ success: true, message: "Equipment Rental API is running" });
});
app.use("/health", healthRoutes);
app.use("/api", apiRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
