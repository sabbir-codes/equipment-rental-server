import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ObjectId } from "mongodb";

import { startApiHarness, type TestUser } from "../test/api-harness.js";

const harness = await startApiHarness();

const valid = {
  name: "Mini Excavator",
  description: "Compact excavator for small construction sites.",
  category: "construction",
  location: "Dhaka, Gulshan",
  rentalPrice: 180.5,
  rentalType: "daily",
  availableQuantity: 2,
  condition: "Good",
  brand: "CAT",
  model: "301.7",
  image: "https://i.ibb.co/abc123/excavator.jpg",
  terms: "Return clean. Fuel is not included.",
};

describe("Equipment API", { skip: harness ? false : "no MongoDB configured (set MONGODB_URI or TEST_MONGODB_URI)" }, () => {
  const h = harness!;
  let owner: TestUser, otherOwner: TestUser, customer: TestUser, admin: TestUser;
  let itemId: string;

  before(async () => {
    [owner, otherOwner, customer, admin] = await Promise.all([
      h.createUser("owner", "Owner One"),
      h.createUser("owner", "Owner Two"),
      h.createUser("customer"),
      h.createUser("admin"),
    ]);
  });
  after(() => h.stop());

  describe("POST /api/equipment (create)", () => {
    it("401 without a token", async () => {
      assert.equal((await h.call("POST", "/api/equipment", { body: valid })).status, 401);
    });

    it("403 for customers and admins (owners only)", async () => {
      assert.equal((await h.call("POST", "/api/equipment", { token: customer.token, body: valid })).status, 403);
      assert.equal((await h.call("POST", "/api/equipment", { token: admin.token, body: valid })).status, 403);
    });

    it("201 for an owner; status is pending and owner comes from the token", async () => {
      const r = await h.call("POST", "/api/equipment", { token: owner.token, body: valid });
      assert.equal(r.status, 201);
      assert.equal(r.body.data.status, "pending");
      assert.equal(r.body.data.owner.id, owner.id);
      assert.equal(r.body.data.owner.name, "Owner One");
      assert.equal(r.body.data.rentalPrice, 180.5);
      itemId = r.body.data._id;

      const stored = await h.db().collection("equipment").findOne({ _id: new ObjectId(itemId) });
      assert.equal(stored?.rentalPriceCents, 18_050);
      assert.equal(stored?.ownerId, owner.id);
    });

    it("400 when the client tries to set status or ownership", async () => {
      for (const extra of [{ status: "approved" }, { ownerId: otherOwner.id }, { owner: { name: "x" } }]) {
        const r = await h.call("POST", "/api/equipment", { token: owner.token, body: { ...valid, ...extra } });
        assert.equal(r.status, 400, JSON.stringify(extra));
        assert.match(r.body.message, /set by the server/);
      }
    });

    it("400 for invalid or missing fields", async () => {
      const cases: Record<string, unknown>[] = [
        { name: "ab" },
        { category: "boats" },
        { rentalPrice: -5 },
        { rentalPrice: 10.123 },
        { rentalPrice: "180" },
        { rentalType: "hourly" },
        { availableQuantity: 1.5 },
        { image: "https://evil.example/x.jpg" },
        { image: "http://i.ibb.co/x.jpg" },
        { unexpected: true },
      ];
      for (const patch of cases) {
        const r = await h.call("POST", "/api/equipment", { token: owner.token, body: { ...valid, ...patch } });
        assert.equal(r.status, 400, JSON.stringify(patch));
      }
      const { name: _omit, ...missingName } = valid;
      const r = await h.call("POST", "/api/equipment", { token: owner.token, body: missingName });
      assert.equal(r.status, 400);
      assert.match(r.body.message, /Missing required field\(s\): name/);
    });
  });

  describe("visibility before approval", () => {
    it("pending items are not in the public list", async () => {
      const r = await h.call("GET", "/api/equipment");
      assert.equal(r.status, 200);
      assert.equal(r.body.data.items.some((i: { _id: string }) => i._id === itemId), false);
    });

    it("details: hidden (404) from customers and other owners, visible to the owner and admins", async () => {
      assert.equal((await h.call("GET", `/api/equipment/${itemId}`, { token: customer.token })).status, 404);
      assert.equal((await h.call("GET", `/api/equipment/${itemId}`, { token: otherOwner.token })).status, 404);
      assert.equal((await h.call("GET", `/api/equipment/${itemId}`, { token: owner.token })).status, 200);
      assert.equal((await h.call("GET", `/api/equipment/${itemId}`, { token: admin.token })).status, 200);
    });
  });

  describe("GET /api/equipment/mine", () => {
    it("returns only the caller's listings, including pending ones", async () => {
      const mine = await h.call("GET", "/api/equipment/mine", { token: owner.token });
      assert.equal(mine.status, 200);
      assert.deepEqual(mine.body.data.map((i: { _id: string }) => i._id), [itemId]);
      assert.equal(mine.body.data[0].status, "pending");

      const theirs = await h.call("GET", "/api/equipment/mine", { token: otherOwner.token });
      assert.deepEqual(theirs.body.data, []);
    });

    it("401 without a token, 403 for customers", async () => {
      assert.equal((await h.call("GET", "/api/equipment/mine")).status, 401);
      assert.equal((await h.call("GET", "/api/equipment/mine", { token: customer.token })).status, 403);
    });
  });

  describe("PATCH /api/equipment/:id/status (admin moderation)", () => {
    it("403 for owners (including the item's own owner) and customers", async () => {
      for (const u of [owner, customer]) {
        const r = await h.call("PATCH", `/api/equipment/${itemId}/status`, { token: u.token, body: { status: "approved" } });
        assert.equal(r.status, 403);
      }
    });

    it("400 for invalid status values or extra fields", async () => {
      for (const body of [{ status: "pending" }, { status: "live" }, {}, { status: "approved", ownerId: "x" }]) {
        assert.equal((await h.call("PATCH", `/api/equipment/${itemId}/status`, { token: admin.token, body })).status, 400);
      }
    });

    it("admin can reject with a reason, then approve (which clears the reason)", async () => {
      const rejected = await h.call("PATCH", `/api/equipment/${itemId}/status`, {
        token: admin.token,
        body: { status: "rejected", reason: "Photo is unclear" },
      });
      assert.equal(rejected.status, 200);
      assert.equal(rejected.body.data.status, "rejected");
      assert.equal(rejected.body.data.rejectionReason, "Photo is unclear");

      const approved = await h.call("PATCH", `/api/equipment/${itemId}/status`, { token: admin.token, body: { status: "approved" } });
      assert.equal(approved.status, 200);
      assert.equal(approved.body.data.status, "approved");
      assert.equal(approved.body.data.rejectionReason, null);
    });

    it("404 for a missing item", async () => {
      const r = await h.call("PATCH", `/api/equipment/${new ObjectId()}/status`, { token: admin.token, body: { status: "approved" } });
      assert.equal(r.status, 404);
    });

    it("approved items appear in the public list, featured and search", async () => {
      const list = await h.call("GET", "/api/equipment?search=excavator&category=construction&sort=price_desc");
      assert.deepEqual(list.body.data.items.map((i: { _id: string }) => i._id), [itemId]);
      assert.equal(list.body.data.items[0].rentalPrice, 180.5);
      const featured = await h.call("GET", "/api/equipment/featured");
      assert.equal(featured.body.data.some((i: { _id: string }) => i._id === itemId), true);
      const outOfRange = await h.call("GET", "/api/equipment?maxPrice=100");
      assert.equal(outOfRange.body.data.meta.total, 0);
    });
  });

  describe("PATCH /api/equipment/:id (update)", () => {
    it("403 for another owner and for customers", async () => {
      assert.equal((await h.call("PATCH", `/api/equipment/${itemId}`, { token: otherOwner.token, body: { name: "Hijacked" } })).status, 403);
      assert.equal((await h.call("PATCH", `/api/equipment/${itemId}`, { token: customer.token, body: { name: "Hijacked" } })).status, 403);
    });

    it("owner can update editable fields; price is stored in cents", async () => {
      const r = await h.call("PATCH", `/api/equipment/${itemId}`, {
        token: owner.token,
        body: { rentalPrice: 199.99, availableQuantity: 3 },
      });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.rentalPrice, 199.99);
      assert.equal(r.body.data.availableQuantity, 3);
      assert.equal(r.body.data.status, "approved"); // unchanged
      const stored = await h.db().collection("equipment").findOne({ _id: new ObjectId(itemId) });
      assert.equal(stored?.rentalPriceCents, 19_999);
    });

    it("owner cannot change status or ownership through update", async () => {
      for (const body of [{ status: "pending" }, { ownerId: otherOwner.id }, { rejectionReason: "x" }]) {
        assert.equal((await h.call("PATCH", `/api/equipment/${itemId}`, { token: owner.token, body })).status, 400);
      }
    });

    it("admin can update any listing", async () => {
      const r = await h.call("PATCH", `/api/equipment/${itemId}`, { token: admin.token, body: { location: "Dhaka, Banani" } });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.location, "Dhaka, Banani");
    });

    it("400 for an empty body, an invalid id or invalid values; 404 for a missing item", async () => {
      assert.equal((await h.call("PATCH", `/api/equipment/${itemId}`, { token: owner.token, body: {} })).status, 400);
      assert.equal((await h.call("PATCH", "/api/equipment/not-an-id", { token: owner.token, body: { name: "Valid name" } })).status, 400);
      assert.equal((await h.call("PATCH", `/api/equipment/${itemId}`, { token: owner.token, body: { availableQuantity: -1 } })).status, 400);
      assert.equal((await h.call("PATCH", `/api/equipment/${new ObjectId()}`, { token: owner.token, body: { name: "Valid name" } })).status, 404);
    });
  });

  describe("DELETE /api/equipment/:id", () => {
    it("403 for another owner and for customers", async () => {
      assert.equal((await h.call("DELETE", `/api/equipment/${itemId}`, { token: otherOwner.token })).status, 403);
      assert.equal((await h.call("DELETE", `/api/equipment/${itemId}`, { token: customer.token })).status, 403);
    });

    it("409 while a paid booking still reserves it", async () => {
      const booking = await h.db().collection("bookings").insertOne({
        equipmentId: new ObjectId(itemId),
        bookingStatus: "confirmed",
        endDate: new Date(Date.now() + 7 * 86_400_000),
      });
      const r = await h.call("DELETE", `/api/equipment/${itemId}`, { token: owner.token });
      assert.equal(r.status, 409);
      await h.db().collection("bookings").deleteOne({ _id: booking.insertedId });
    });

    it("owner deletes their item; favorites are removed with it", async () => {
      await h.db().collection("favorites").insertOne({ userId: customer.id, equipmentId: new ObjectId(itemId), createdAt: new Date() });
      const r = await h.call("DELETE", `/api/equipment/${itemId}`, { token: owner.token });
      assert.equal(r.status, 200);
      assert.equal(await h.db().collection("favorites").countDocuments({ equipmentId: new ObjectId(itemId) }), 0);
      assert.equal((await h.call("GET", `/api/equipment/${itemId}`, { token: admin.token })).status, 404);
    });

    it("admin can delete another owner's item", async () => {
      const created = await h.call("POST", "/api/equipment", { token: otherOwner.token, body: valid });
      const r = await h.call("DELETE", `/api/equipment/${created.body.data._id}`, { token: admin.token });
      assert.equal(r.status, 200);
    });
  });
});
