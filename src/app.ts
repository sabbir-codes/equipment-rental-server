import cors from "cors";
import express from "express";

import { env } from "./config/env.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { notFound } from "./middlewares/not-found.js";
import healthRoutes from "./routes/health.routes.js";
import apiRoutes from "./routes/index.js";

const app = express();

app.disable("x-powered-by");
app.use(cors({ origin: env.clientUrls, credentials: true }));
// Stripe webhook (raw body) must be mounted here, before express.json().
app.use(express.json({ limit: "1mb" }));

app.get("/", (_req, res) => {
  res.json({ success: true, message: "Equipment Rental API is running" });
});
app.use("/health", healthRoutes);
app.use("/api", apiRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
