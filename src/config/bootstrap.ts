import { ensureIndexes } from "./collections.js";
import { connectDB } from "./db.js";

let ready: Promise<void> | null = null;

/**
 * Connects to MongoDB and syncs indexes once per process, on first use.
 * `npm start`/`npm run dev` call it at boot; on Vercel (no long-running process)
 * the `requireDatabase` middleware calls it on the first request of each instance.
 * A failed attempt is forgotten so the next request retries.
 */
export function ensureDatabase(): Promise<void> {
  ready ??= (async () => {
    await connectDB();
    await ensureIndexes();
  })().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  return ready;
}
