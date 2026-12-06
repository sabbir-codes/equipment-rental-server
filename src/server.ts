import app from "./app.js";
import { ensureDatabase } from "./config/bootstrap.js";
import { closeDB } from "./config/db.js";
import { env } from "./config/env.js";

async function start() {
  try {
    await ensureDatabase();
  } catch (error) {
    console.error("Failed to connect to MongoDB:", (error as Error).message);
    process.exit(1);
  }

  const server = app.listen(env.port, () => {
    console.log(`Server listening on http://localhost:${env.port}`);
  });

  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down...`);
    server.close(async () => {
      await closeDB();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

void start();
