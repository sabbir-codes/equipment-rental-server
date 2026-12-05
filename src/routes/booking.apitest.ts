import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import { ObjectId } from "mongodb";

import type { EquipmentStatus, RentalType } from "../constants/equipment.js";
import { newEquipmentDoc } from "../models/equipment.model.js";
import { startApiHarness, type TestUser } from "../test/api-harness.js";

const harness = await startApiHarness();

/** YYYY-MM-DD, `offset` days from today (UTC). */
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe("Bookings API", { skip: harness ? false : "no MongoDB configured" }, () => {
  const h = harness!;
  let alice: TestUser, bob: TestUser, carol: TestUser, ownerA: TestUser, ownerB: TestUser, admin: TestUser;

  async function seedEquipment(
    owner: TestUser,
    opts: { price?: number; type?: RentalType; qty?: number; status?: EquipmentStatus; name?: string } = {},
  ) {
    const doc = newEquipmentDoc(
      {
        name: opts.name ?? "Test Item", description: "Test equipment item.", category: "construction",
        location: "Dhaka", rentalPrice: opts.price ?? 100, rentalType: opts.type ?? "daily",
        availableQuantity: opts.qty ?? 2, condition: "Good", brand: "B", model: "M",
        image: "https://i.ibb.co/x/y.jpg", terms: "Standard terms.",
      },
      { id: owner.id, name: `Owner ${owner.id.slice(-4)}`, email: `${owner.id}@test.dev` },
    );
    await h.db().collection("equipment").insertOne({ ...doc, status: opts.status ?? "approved" });
    return doc._id.toHexString();
  }

  const body = (equipmentId: string, start: number, end: number, quantity = 1, extra: object = {}) => ({
    equipmentId, startDate: day(start), endDate: day(end), quantity,
    contactNumber: "+8801712345678", deliveryAddress: "House 1, Road 2, Dhaka", ...extra,
  });
  const book = (u: TestUser, b: object) => h.call("POST", "/api/bookings", { token: u.token, body: b });

  before(async () => {
    [alice, bob, carol, ownerA, ownerB, admin] = await Promise.all([
      h.createUser("customer", "Alice"),
      h.createUser("customer", "Bob"),
      h.createUser("customer", "Carol"),
      h.createUser("owner", "Owner A"),
      h.createUser("owner", "Owner B"),
      h.createUser("admin"),
    ]);
  });
  after(() => h.stop());

  describe("authorization", () => {
    let item: string;
    before(async () => (item = await seedEquipment(ownerA)));

    it("401 on every endpoint without a token", async () => {
      assert.equal((await h.call("POST", "/api/bookings", { body: body(item, 5, 6) })).status, 401);
      for (const path of ["/api/bookings/my", "/api/bookings/owner", "/api/bookings"]) {
        assert.equal((await h.call("GET", path)).status, 401, path);
      }
    });

    it("only customers can create bookings or list their own", async () => {
      for (const u of [ownerA, admin]) {
        assert.equal((await book(u, body(item, 5, 6))).status, 403);
        assert.equal((await h.call("GET", "/api/bookings/my", { token: u.token })).status, 403);
      }
    });

    it("only owners can list owner rentals; only admins can list all bookings", async () => {
      for (const u of [alice, admin]) assert.equal((await h.call("GET", "/api/bookings/owner", { token: u.token })).status, 403);
      for (const u of [alice, ownerA]) assert.equal((await h.call("GET", "/api/bookings", { token: u.token })).status, 403);
    });

    it("rejects client-supplied amounts, identities and statuses", async () => {
      const attempts = [
        { totalAmount: 1 }, { totalAmountCents: 1 }, { unitPrice: 0.01 },
        { customerId: bob.id }, { ownerId: alice.id },
        { bookingStatus: "confirmed" }, { paymentStatus: "paid" }, { holdExpiresAt: "2099-01-01" },
      ];
      for (const extra of attempts) {
        const r = await book(alice, body(item, 5, 6, 1, extra));
        assert.equal(r.status, 400, JSON.stringify(extra));
        assert.match(r.body.message, /set by the server/);
      }
      assert.equal(await h.db().collection("bookings").countDocuments(), 0);
    });
  });

  describe("validation", () => {
    let item: string;
    before(async () => (item = await seedEquipment(ownerA)));

    it("400 for bad dates", async () => {
      assert.equal((await book(alice, body(item, -3, 2))).status, 400); // start in the past
      assert.equal((await book(alice, body(item, 6, 4))).status, 400); // end before start
      assert.equal((await book(alice, body(item, 1, 400))).status, 400); // > 365 days
      assert.equal((await book(alice, { ...body(item, 1, 2), startDate: "2026-02-30" })).status, 400);
    });

    it("400 for bad quantity, contact or address", async () => {
      for (const quantity of [0, -1, 1.5, "2"]) assert.equal((await book(alice, body(item, 1, 2, quantity as number))).status, 400);
      assert.equal((await book(alice, body(item, 1, 2, 1, { contactNumber: "abc" }))).status, 400);
      assert.equal((await book(alice, body(item, 1, 2, 1, { deliveryAddress: "x" }))).status, 400);
      assert.equal((await book(alice, body(item, 1, 2, 1, { notes: "n".repeat(501) }))).status, 400);
    });

    it("404 for unknown or unapproved equipment, 400 for an invalid id", async () => {
      const pending = await seedEquipment(ownerA, { status: "pending" });
      assert.equal((await book(alice, body(new ObjectId().toHexString(), 1, 2))).status, 404);
      assert.equal((await book(alice, body(pending, 1, 2))).status, 404);
      assert.equal((await book(alice, body("bad-id", 1, 2))).status, 400);
    });
  });

  describe("amount calculation (server-side)", () => {
    it("daily: 180.50 x 4 days x 2 units = 1444.00, stored as cents", async () => {
      const item = await seedEquipment(ownerA, { price: 180.5, type: "daily", qty: 5 });
      const r = await book(alice, body(item, 10, 13, 2));
      assert.equal(r.status, 201);
      assert.equal(r.body.data.days, 4);
      assert.equal(r.body.data.unitPrice, 180.5);
      assert.equal(r.body.data.totalAmount, 1444);
      const stored = await h.db().collection("bookings").findOne({ _id: new ObjectId(r.body.data._id) });
      assert.equal(stored?.totalAmountCents, 144_400);
      assert.equal(stored?.unitPriceCents, 18_050);
    });

    it("weekly: 8 days bills 2 weeks", async () => {
      const item = await seedEquipment(ownerA, { price: 300, type: "weekly" });
      const r = await book(alice, body(item, 10, 17));
      assert.equal(r.body.data.days, 8);
      assert.equal(r.body.data.totalAmount, 600);
    });

    it("monthly: 30 days bills 1 month, 31 days bills 2", async () => {
      const item = await seedEquipment(ownerA, { price: 1400, type: "monthly", qty: 5 });
      assert.equal((await book(alice, body(item, 10, 39))).body.data.totalAmount, 1400);
      assert.equal((await book(bob, body(item, 10, 40))).body.data.totalAmount, 2800);
    });

    it("quote and booking agree on the amount", async () => {
      const item = await seedEquipment(ownerA, { price: 99.99, qty: 3 });
      const quote = await h.call("POST", "/api/bookings/quote", { token: carol.token, body: { equipmentId: item, startDate: day(20), endDate: day(22), quantity: 3 } });
      const created = await book(carol, body(item, 20, 22, 3));
      assert.equal(quote.body.data.totalAmount, 899.91);
      assert.equal(created.body.data.totalAmount, quote.body.data.totalAmount);
    });
  });

  describe("references and statuses", () => {
    it("stores customer from the token, owner from the equipment; pending/unpaid with a hold", async () => {
      const item = await seedEquipment(ownerB, { name: "Generator" });
      const r = await book(bob, body(item, 30, 31, 1, { notes: "Ring the bell" }));
      const stored = await h.db().collection("bookings").findOne({ _id: new ObjectId(r.body.data._id) });
      assert.equal(stored?.customerId, bob.id);
      assert.equal(stored?.ownerId, ownerB.id);
      assert.equal(stored?.equipmentId.toHexString(), item);
      assert.equal(stored?.equipment.name, "Generator");
      assert.equal(stored?.customer.name, "Bob");
      assert.equal(stored?.bookingStatus, "pending");
      assert.equal(stored?.paymentStatus, "unpaid");
      assert.ok(stored?.holdExpiresAt > new Date());
      assert.equal(stored?.notes, "Ring the bell");
    });
  });

  describe("availability and conflicts", () => {
    let item: string;
    beforeEach(async () => {
      await h.db().collection("bookings").deleteMany({});
      item = await seedEquipment(ownerA, { qty: 2 });
    });

    it("blocks overlapping bookings beyond the available quantity", async () => {
      assert.equal((await book(alice, body(item, 10, 12, 2))).status, 201);
      const r = await book(bob, body(item, 12, 14, 1)); // overlaps on day 12
      assert.equal(r.status, 409);
      assert.match(r.body.message, /fully booked/);
    });

    it("counts units per day: partial quantities and adjacent dates", async () => {
      assert.equal((await book(alice, body(item, 10, 12, 1))).status, 201);
      assert.equal((await book(bob, body(item, 11, 11, 1))).status, 201); // 2nd unit on day 11
      assert.equal((await book(carol, body(item, 11, 12, 1))).status, 409); // day 11 is full
      assert.equal((await book(carol, body(item, 12, 12, 2))).status, 409); // only 1 free on day 12
      assert.equal((await book(carol, body(item, 12, 12, 1))).status, 201); // 1 free on day 12
      assert.equal((await book(carol, body(item, 13, 15, 2))).status, 201); // after the others end
    });

    it("non-overlapping bookings inside a long range don't add up", async () => {
      // 2 units: day 10-11 uses 1, day 14-15 uses 1 -> peak is 1 on any day of 10..15
      assert.equal((await book(alice, body(item, 10, 11, 1))).status, 201);
      assert.equal((await book(bob, body(item, 14, 15, 1))).status, 201);
      assert.equal((await book(carol, body(item, 10, 15, 1))).status, 201); // peak becomes 2
      const fourth = await h.createUser("customer", "Dave");
      assert.equal((await book(fourth, body(item, 10, 15, 1))).status, 409);
      assert.equal((await book(fourth, body(item, 12, 13, 1))).status, 201); // days 12-13 had 1 free
    });

    it("409 for the same customer booking the same item on overlapping dates twice", async () => {
      assert.equal((await book(alice, body(item, 10, 12, 1))).status, 201);
      const r = await book(alice, body(item, 11, 13, 1));
      assert.equal(r.status, 409);
      assert.match(r.body.message, /already have a booking/);
    });

    it("expired holds and cancelled/completed bookings don't block; confirmed ones do", async () => {
      const base = { equipmentId: new ObjectId(item), startDate: new Date(`${day(10)}T00:00:00Z`), endDate: new Date(`${day(12)}T00:00:00Z`), quantity: 2 };
      await h.db().collection("bookings").insertMany([
        { ...base, bookingStatus: "pending", paymentStatus: "unpaid", holdExpiresAt: new Date(Date.now() - 60_000) },
        { ...base, bookingStatus: "cancelled", paymentStatus: "unpaid", holdExpiresAt: null },
        { ...base, bookingStatus: "completed", paymentStatus: "paid", holdExpiresAt: null },
      ]);
      assert.equal((await book(alice, body(item, 10, 12, 2))).status, 201);

      await h.db().collection("bookings").deleteMany({});
      await h.db().collection("bookings").insertOne({ ...base, quantity: 1, bookingStatus: "confirmed", paymentStatus: "paid", holdExpiresAt: null });
      assert.equal((await book(alice, body(item, 10, 12, 2))).status, 409);
      assert.equal((await book(alice, body(item, 10, 12, 1))).status, 201);
    });

    it("concurrent requests cannot oversell: 6 parallel bookings for 2 units -> exactly 2 succeed", async () => {
      const customers = await Promise.all(Array.from({ length: 6 }, (_, i) => h.createUser("customer", `Rush ${i}`)));
      const results = await Promise.all(customers.map((c) => book(c, body(item, 50, 52, 1))));
      const statuses = results.map((r) => r.status).sort();
      assert.deepEqual(statuses, [201, 201, 409, 409, 409, 409]);
      const held = await h.db().collection("bookings").aggregate([{ $match: { equipmentId: new ObjectId(item) } }, { $group: { _id: null, q: { $sum: "$quantity" } } }]).toArray();
      assert.equal(held[0]?.q, 2);
    });
  });

  describe("listing", () => {
    before(async () => {
      await h.db().collection("bookings").deleteMany({});
      const a = await seedEquipment(ownerA, { name: "A-Item", price: 10 });
      const b = await seedEquipment(ownerB, { name: "B-Item", price: 20 });
      await book(alice, body(a, 60, 61));
      await book(bob, body(a, 62, 62));
      await book(alice, body(b, 60, 60));
    });

    it("customer sees only their own bookings, with decimal amounts", async () => {
      const r = await h.call("GET", "/api/bookings/my", { token: alice.token });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.meta.total, 2);
      assert.ok(r.body.data.items.every((i: { customer: { id: string } }) => i.customer.id === alice.id));
      assert.equal(typeof r.body.data.items[0].totalAmount, "number");
    });

    it("owner sees only rentals of their own equipment", async () => {
      const a = await h.call("GET", "/api/bookings/owner", { token: ownerA.token });
      assert.equal(a.body.data.meta.total, 2);
      assert.ok(a.body.data.items.every((i: { owner: { id: string } }) => i.owner.id === ownerA.id));
      const b = await h.call("GET", "/api/bookings/owner", { token: ownerB.token });
      assert.equal(b.body.data.meta.total, 1);
    });

    it("admin sees all bookings and can filter and paginate", async () => {
      const all = await h.call("GET", "/api/bookings", { token: admin.token });
      assert.equal(all.body.data.meta.total, 3);
      const page = await h.call("GET", "/api/bookings?limit=2&page=2", { token: admin.token });
      assert.equal(page.body.data.items.length, 1);
      const unpaid = await h.call("GET", "/api/bookings?paymentStatus=unpaid", { token: admin.token });
      assert.equal(unpaid.body.data.meta.total, 3);
      assert.equal((await h.call("GET", "/api/bookings?bookingStatus=bogus", { token: admin.token })).status, 400);
    });

    it("expired holds show as cancelled in listings", async () => {
      await h.db().collection("bookings").updateMany({ customerId: bob.id }, { $set: { holdExpiresAt: new Date(Date.now() - 1000) } });
      const r = await h.call("GET", "/api/bookings/my", { token: bob.token });
      assert.equal(r.body.data.items[0].bookingStatus, "cancelled");
      assert.equal(r.body.data.items[0].paymentStatus, "unpaid");
    });
  });
});
