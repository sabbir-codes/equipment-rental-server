import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { startApiHarness } from "../test/api-harness.js";

const harness = await startApiHarness();

describe("ensureIndexes", { skip: harness ? false : "no MongoDB configured" }, () => {
  const h = harness!;
  after(() => h.stop());

  it("renames same-key indexes created under other names instead of failing", async () => {
    const { ensureIndexes } = await import("./collections.js");
    const db = h.db();

    // Reproduce a database touched by an earlier version: custom names for managed keys.
    await db.collection("user").dropIndexes();
    await db.collection("payments").dropIndexes().catch(() => undefined);
    await db.collection("user").createIndex({ role: 1, createdAt: -1 }, { name: "role_createdAt" });
    await db.collection("user").createIndex({ createdAt: -1 }, { name: "createdAt" });
    await db.collection("user").createIndex({ email: 1 }, { name: "user_email_uidx", unique: true }); // Better Auth's
    await db.collection("payments").createIndex({ stripeSessionId: 1 }, { name: "stripeSession_unique", unique: true });
    await db.collection("payments").createIndex({ bookingId: 1 }, { name: "booking" });

    await ensureIndexes();
    await ensureIndexes(); // and stays idempotent

    const userNames = (await db.collection("user").indexes()).map((i) => i.name).sort();
    assert.deepEqual(userNames, ["_id_", "createdAt_-1", "role_1_createdAt_-1", "user_email_uidx"]);

    const payments = await db.collection("payments").indexes();
    const session = payments.find((i) => i.name === "stripeSessionId_1");
    assert.ok(session?.unique, "unique stripeSessionId index recreated under its default name");
    assert.equal(payments.some((i) => ["stripeSession_unique", "booking"].includes(i.name ?? "")), false);
  });
});
