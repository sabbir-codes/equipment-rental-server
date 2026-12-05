import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ObjectId } from "mongodb";

import { startApiHarness, type TestUser } from "../test/api-harness.js";

const harness = await startApiHarness();

/** A date inside the month `back` months ago (UTC, 10th at noon). */
const monthsAgo = (back: number) => {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - back, 10, 12));
};
const key = (d: Date) => d.toISOString().slice(0, 7);

describe("Analytics API", { skip: harness ? false : "no MongoDB configured" }, () => {
  const h = harness!;
  let admin: TestUser, ownerA: TestUser, ownerB: TestUser, customer: TestUser;

  before(async () => {
    [admin, ownerA, ownerB, customer] = await Promise.all([
      h.createUser("admin"), h.createUser("owner", "Owner A"), h.createUser("owner", "Owner B"), h.createUser("customer"),
    ]);
    const db = h.db();
    const eq = (ownerId: string, status: string) => ({ _id: new ObjectId(), ownerId, status, name: "x", createdAt: new Date() });
    const aItems = [eq(ownerA.id, "approved"), eq(ownerA.id, "approved"), eq(ownerA.id, "pending")];
    const bItems = [eq(ownerB.id, "approved"), eq(ownerB.id, "pending"), eq(ownerB.id, "rejected")];
    await db.collection("equipment").insertMany([...aItems, ...bItems]);

    const booking = (ownerId: string, equipmentId: ObjectId, bookingStatus: string, createdAt: Date) =>
      ({ _id: new ObjectId(), ownerId, customerId: customer.id, equipmentId, bookingStatus, paymentStatus: "paid", createdAt });
    const bookings = [
      booking(ownerA.id, aItems[0]!._id, "completed", monthsAgo(0)),
      booking(ownerA.id, aItems[0]!._id, "completed", monthsAgo(2)),
      booking(ownerA.id, aItems[1]!._id, "confirmed", monthsAgo(0)),
      booking(ownerA.id, aItems[1]!._id, "cancelled", monthsAgo(0)),
      booking(ownerB.id, bItems[0]!._id, "completed", monthsAgo(1)),
      booking(ownerB.id, bItems[0]!._id, "active", monthsAgo(14)), // outside the 12-month window
    ];
    await db.collection("bookings").insertMany(bookings);

    const pay = (b: (typeof bookings)[number], amountCents: number, status: string, paidAt: Date | null) =>
      ({ bookingId: b._id, ownerId: b.ownerId, customerId: customer.id, amountCents, status, paidAt, stripeSessionId: `cs_${b._id}` });
    await db.collection("payments").insertMany([
      pay(bookings[0]!, 100_050, "succeeded", monthsAgo(0)), // A: 1000.50 this month
      pay(bookings[1]!, 20_000, "succeeded", monthsAgo(2)), //  A: 200.00 two months ago
      pay(bookings[2]!, 5_025, "succeeded", monthsAgo(0)), //   A: 50.25 this month
      pay(bookings[3]!, 9_900, "refunded", monthsAgo(0)), //    A: refunded -> excluded
      pay(bookings[4]!, 30_000, "succeeded", monthsAgo(1)), //  B: 300.00 last month
      pay(bookings[5]!, 70_000, "succeeded", monthsAgo(14)), // B: 700.00 long ago (in total, not in months)
    ]);
    // a pending (unpaid) checkout payment never counts
    await db.collection("payments").insertOne({ ownerId: ownerA.id, amountCents: 99_999, status: "pending", paidAt: null, stripeSessionId: "cs_pending" });
  });
  after(() => h.stop());

  describe("authorization", () => {
    it("401 without a token", async () => {
      assert.equal((await h.call("GET", "/api/analytics/admin")).status, 401);
      assert.equal((await h.call("GET", "/api/analytics/owner")).status, 401);
    });
    it("admin analytics: admins only", async () => {
      for (const u of [customer, ownerA]) assert.equal((await h.call("GET", "/api/analytics/admin", { token: u.token })).status, 403);
    });
    it("owner analytics: owners only", async () => {
      for (const u of [customer, admin]) assert.equal((await h.call("GET", "/api/analytics/owner", { token: u.token })).status, 403);
    });
  });

  describe("admin", () => {
    it("totals are computed from the collections", async () => {
      const r = await h.call("GET", "/api/analytics/admin", { token: admin.token });
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.data.totals, {
        users: 4,
        equipment: 6,
        bookings: 6,
        pendingApprovals: 2,
        completedRentals: 3,
        revenue: 2250.75, // 1000.50 + 200 + 50.25 + 300 + 700 (refunded + pending excluded)
      });
      assert.deepEqual(r.body.data.bookingsByStatus, { completed: 3, confirmed: 1, cancelled: 1, active: 1 });
    });

    it("monthly statistics: 12 calendar months, gaps filled, outside-window data excluded", async () => {
      const { monthly } = (await h.call("GET", "/api/analytics/admin", { token: admin.token })).body.data;
      assert.equal(monthly.length, 12);
      assert.equal(monthly.at(-1).month, key(monthsAgo(0)));
      assert.equal(monthly[0].month, key(monthsAgo(11)));
      const at = (back: number) => monthly.find((m: { month: string }) => m.month === key(monthsAgo(back)));
      assert.deepEqual(at(0), { month: key(monthsAgo(0)), bookings: 2, cancelled: 1, revenue: 1050.75 });
      assert.deepEqual(at(1), { month: key(monthsAgo(1)), bookings: 1, cancelled: 0, revenue: 300 });
      assert.deepEqual(at(2), { month: key(monthsAgo(2)), bookings: 1, cancelled: 0, revenue: 200 });
      assert.deepEqual(at(5), { month: key(monthsAgo(5)), bookings: 0, cancelled: 0, revenue: 0 });
      const windowRevenue = monthly.reduce((t: number, m: { revenue: number }) => t + m.revenue, 0);
      assert.equal(Math.round(windowRevenue * 100), 155_075); // excludes the 14-month-old 700
    });
  });

  describe("owner", () => {
    it("only includes the current owner's data", async () => {
      const a = (await h.call("GET", "/api/analytics/owner", { token: ownerA.token })).body.data;
      assert.deepEqual(a.totals, {
        listedEquipment: 3, approvedEquipment: 2, pendingEquipment: 1,
        completedRentals: 2, activeRentals: 1, earnings: 1250.75,
      });
      const b = (await h.call("GET", "/api/analytics/owner", { token: ownerB.token })).body.data;
      assert.deepEqual(b.totals, {
        listedEquipment: 3, approvedEquipment: 1, pendingEquipment: 1,
        completedRentals: 1, activeRentals: 1, earnings: 1000,
      });
    });

    it("monthly earnings for the owner", async () => {
      const { monthly } = (await h.call("GET", "/api/analytics/owner", { token: ownerA.token })).body.data;
      assert.equal(monthly.length, 12);
      const at = (back: number) => monthly.find((m: { month: string }) => m.month === key(monthsAgo(back)));
      assert.deepEqual(at(0), { month: key(monthsAgo(0)), earnings: 1050.75, rentals: 2 });
      assert.deepEqual(at(1), { month: key(monthsAgo(1)), earnings: 0, rentals: 0 }); // owner B's month
      assert.deepEqual(at(2), { month: key(monthsAgo(2)), earnings: 200, rentals: 1 });
    });

    it("a brand-new owner gets zeros, not errors", async () => {
      const fresh = await h.createUser("owner");
      const r = await h.call("GET", "/api/analytics/owner", { token: fresh.token });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.totals.earnings, 0);
      assert.ok(r.body.data.monthly.every((m: { earnings: number }) => m.earnings === 0));
    });
  });
});
