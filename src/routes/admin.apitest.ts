import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ObjectId } from "mongodb";

import type { PaymentGateway } from "../config/stripe.js";
import type { EquipmentStatus } from "../constants/equipment.js";
import { newEquipmentDoc } from "../models/equipment.model.js";
import { startApiHarness, type TestUser } from "../test/api-harness.js";

const harness = await startApiHarness();

class FakeGateway implements PaymentGateway {
  refunds: string[] = [];
  expired: string[] = [];
  failRefund = false;
  async createCheckoutSession() { return { id: "cs_unused", url: "https://checkout.stripe.com/x" }; }
  async retrieveCheckoutSession(): Promise<never> { throw new Error("unused"); }
  async expireCheckoutSession(id: string) { this.expired.push(id); }
  async refundPaymentIntent(id: string) {
    if (this.failRefund) throw new Error("Stripe refund failed");
    this.refunds.push(id);
  }
}

describe("Admin APIs", { skip: harness ? false : "no MongoDB configured" }, () => {
  const h = harness!;
  const gateway = new FakeGateway();
  let admin: TestUser, customer: TestUser, owner: TestUser, promoted: TestUser;

  async function seedEquipment(name: string, status: EquipmentStatus, by = owner) {
    const doc = newEquipmentDoc(
      {
        name, description: "Test equipment item.", category: "event", location: "Dhaka",
        rentalPrice: 50, rentalType: "daily", availableQuantity: 2, condition: "Good",
        brand: "B", model: "M", image: "https://i.ibb.co/x/y.jpg", terms: "Standard terms.",
      },
      { id: by.id, name: "Owner Person", email: "owner.person@test.dev" },
    );
    await h.db().collection("equipment").insertOne({ ...doc, status });
    return doc;
  }

  /** A booking already paid via Stripe (with its payment record). */
  async function seedPaidBooking(status: "confirmed" | "active" = "confirmed") {
    const eq = await seedEquipment(`Paid item ${Math.random()}`, "approved");
    const _id = new ObjectId();
    const sessionId = `cs_test_${_id.toHexString()}`;
    await h.db().collection("bookings").insertOne({
      _id, equipmentId: eq._id, customerId: customer.id, ownerId: owner.id,
      equipment: { name: eq.name, image: eq.image, rentalType: "daily" },
      customer: { name: "C", email: "c@test.dev" }, owner: { name: "O", email: "o@test.dev" },
      startDate: new Date("2027-01-10T00:00:00Z"), endDate: new Date("2027-01-11T00:00:00Z"), days: 2, quantity: 1,
      unitPriceCents: 5000, totalAmountCents: 10_000, currency: "usd", contactNumber: "+8801700000000",
      deliveryAddress: "Dhaka", notes: null, bookingStatus: status, paymentStatus: "paid", holdExpiresAt: null,
      stripeSessionId: sessionId, createdAt: new Date(), updatedAt: new Date(),
    });
    await h.db().collection("payments").insertOne({
      bookingId: _id, equipmentId: eq._id, customerId: customer.id, ownerId: owner.id, amountCents: 10_000,
      currency: "usd", provider: "stripe", stripeSessionId: sessionId, stripePaymentIntentId: `pi_${_id.toHexString()}`,
      status: "succeeded", paidAt: new Date(), createdAt: new Date(), updatedAt: new Date(),
    });
    return _id.toHexString();
  }

  before(async () => {
    const { setPaymentGateway } = await import("../config/stripe.js");
    setPaymentGateway(gateway);
    [admin, customer, owner, promoted] = await Promise.all([
      h.createUser("admin", "Ada Admin"),
      h.createUser("customer", "Cora Customer"),
      h.createUser("owner", "Oscar Owner"),
      h.createUser("customer", "Pat Promoted"),
    ]);
  });
  after(() => h.stop());

  describe("protection", () => {
    it("401 without a token and 403 for customers/owners on every admin endpoint", async () => {
      const id = new ObjectId().toHexString();
      const calls: [string, string, object?][] = [
        ["GET", "/api/users"],
        ["PATCH", `/api/users/${id}/role`, { role: "owner" }],
        ["GET", "/api/equipment/admin"],
        ["PATCH", `/api/equipment/${id}/status`, { status: "approved" }],
        ["GET", "/api/bookings"],
        ["PATCH", `/api/bookings/${id}/status`, { status: "completed" }],
      ];
      for (const [method, path, body] of calls) {
        assert.equal((await h.call(method, path, { body })).status, 401, `${method} ${path}`);
        for (const u of [customer, owner]) {
          assert.equal((await h.call(method, path, { token: u.token, body })).status, 403, `${u.role} ${method} ${path}`);
        }
      }
    });
  });

  describe("users", () => {
    it("lists all users with search, role filter and pagination", async () => {
      const all = await h.call("GET", "/api/users", { token: admin.token });
      assert.equal(all.status, 200);
      assert.equal(all.body.data.meta.total, 4);
      assert.ok(all.body.data.items.every((u: Record<string, unknown>) => "role" in u && "createdAt" in u && !("password" in u)));

      const search = await h.call("GET", "/api/users?search=oscar", { token: admin.token });
      assert.deepEqual(search.body.data.items.map((u: { name: string }) => u.name), ["Oscar Owner"]);

      const owners = await h.call("GET", "/api/users?role=owner", { token: admin.token });
      assert.deepEqual(owners.body.data.items.map((u: { id: string }) => u.id), [owner.id]);

      const page = await h.call("GET", "/api/users?limit=3&page=2", { token: admin.token });
      assert.equal(page.body.data.items.length, 1);
      assert.equal((await h.call("GET", "/api/users?role=superuser", { token: admin.token })).status, 400);
    });

    it("role change takes effect on the user's very next request (role read from the DB)", async () => {
      assert.equal((await h.call("GET", "/api/equipment/mine", { token: promoted.token })).status, 403);
      const r = await h.call("PATCH", `/api/users/${promoted.id}/role`, { token: admin.token, body: { role: "owner" } });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.role, "owner");
      assert.equal((await h.call("GET", "/api/equipment/mine", { token: promoted.token })).status, 200, "same token, new role");
    });

    it("validates the body and target", async () => {
      const path = `/api/users/${customer.id}/role`;
      assert.equal((await h.call("PATCH", path, { token: admin.token, body: { role: "root" } })).status, 400);
      assert.equal((await h.call("PATCH", path, { token: admin.token, body: { role: "owner", email: "x@y.z" } })).status, 400);
      assert.equal((await h.call("PATCH", "/api/users/nope/role", { token: admin.token, body: { role: "owner" } })).status, 400);
      assert.equal((await h.call("PATCH", `/api/users/${new ObjectId()}/role`, { token: admin.token, body: { role: "owner" } })).status, 404);
    });

    it("an admin can't remove their own admin role", async () => {
      const r = await h.call("PATCH", `/api/users/${admin.id}/role`, { token: admin.token, body: { role: "customer" } });
      assert.equal(r.status, 400);
      assert.match(r.body.message, /own admin role/);
    });
  });

  describe("equipment", () => {
    before(async () => {
      await seedEquipment("Pending Speaker", "pending");
      await seedEquipment("Rejected Tent", "rejected");
      await seedEquipment("Approved Stage", "approved");
    });

    it("lists every status with owner info and per-status counts", async () => {
      const r = await h.call("GET", "/api/equipment/admin", { token: admin.token });
      assert.equal(r.status, 200);
      const statuses = new Set(r.body.data.items.map((i: { status: string }) => i.status));
      assert.deepEqual([...statuses].sort(), ["approved", "pending", "rejected"]);
      assert.equal(r.body.data.items[0].owner.id, owner.id);
      assert.ok(r.body.data.counts.pending >= 1 && r.body.data.counts.rejected >= 1);
    });

    it("filters by status and searches by owner", async () => {
      const pending = await h.call("GET", "/api/equipment/admin?status=pending", { token: admin.token });
      assert.ok(pending.body.data.items.every((i: { status: string }) => i.status === "pending"));
      const byOwner = await h.call("GET", "/api/equipment/admin?search=owner.person", { token: admin.token });
      assert.ok(byOwner.body.data.meta.total >= 3);
      assert.equal((await h.call("GET", "/api/equipment/admin?status=live", { token: admin.token })).status, 400);
    });

    it("approve, reject (with reason), update and delete work end to end", async () => {
      const item = await seedEquipment("Moderated Mixer", "pending");
      const id = item._id.toHexString();
      const rej = await h.call("PATCH", `/api/equipment/${id}/status`, { token: admin.token, body: { status: "rejected", reason: "Blurry photo" } });
      assert.equal(rej.body.data.rejectionReason, "Blurry photo");
      assert.equal((await h.call("PATCH", `/api/equipment/${id}/status`, { token: admin.token, body: { status: "approved" } })).body.data.status, "approved");
      assert.equal((await h.call("PATCH", `/api/equipment/${id}`, { token: admin.token, body: { rentalPrice: 75.25 } })).body.data.rentalPrice, 75.25);
      assert.equal((await h.call("DELETE", `/api/equipment/${id}`, { token: admin.token })).status, 200);
    });
  });

  describe("rentals", () => {
    it("confirmed -> active -> completed; invalid transitions are 409", async () => {
      const id = await seedPaidBooking();
      assert.equal((await h.call("PATCH", `/api/bookings/${id}/status`, { token: admin.token, body: { status: "active" } })).body.data.bookingStatus, "active");
      assert.equal((await h.call("PATCH", `/api/bookings/${id}/status`, { token: admin.token, body: { status: "completed" } })).body.data.bookingStatus, "completed");
      const back = await h.call("PATCH", `/api/bookings/${id}/status`, { token: admin.token, body: { status: "active" } });
      assert.equal(back.status, 409);
      assert.equal((await h.call("PATCH", `/api/bookings/${id}/status`, { token: admin.token, body: { status: "cancelled" } })).status, 409);
    });

    it("cancelling a paid booking refunds it exactly once", async () => {
      const id = await seedPaidBooking("active");
      const results = await Promise.all([1, 2, 3].map(() => h.call("PATCH", `/api/bookings/${id}/status`, { token: admin.token, body: { status: "cancelled" } })));
      assert.equal(results.filter((r) => r.status === 200).length, 1);
      assert.ok(results.filter((r) => r.status !== 200).every((r) => r.status === 409));
      assert.equal(gateway.refunds.filter((p) => p === `pi_${id}`).length, 1);

      const b = await h.db().collection("bookings").findOne({ _id: new ObjectId(id) });
      assert.equal(b?.bookingStatus, "cancelled");
      assert.equal(b?.paymentStatus, "refunded");
      assert.equal((await h.db().collection("payments").findOne({ bookingId: new ObjectId(id) }))?.status, "refunded");
    });

    it("if Stripe's refund fails, the booking is left unchanged (502) and can be retried", async () => {
      const id = await seedPaidBooking();
      gateway.failRefund = true;
      const r = await h.call("PATCH", `/api/bookings/${id}/status`, { token: admin.token, body: { status: "cancelled" } });
      gateway.failRefund = false;
      assert.equal(r.status, 502);
      const b = await h.db().collection("bookings").findOne({ _id: new ObjectId(id) });
      assert.equal(b?.bookingStatus, "confirmed");
      assert.equal(b?.paymentStatus, "paid");
      assert.equal((await h.call("PATCH", `/api/bookings/${id}/status`, { token: admin.token, body: { status: "cancelled" } })).status, 200);
    });

    it("cancelling an unpaid checkout releases the hold and expires the Stripe session", async () => {
      const eq = await seedEquipment("Hold item", "approved");
      const _id = new ObjectId();
      await h.db().collection("bookings").insertOne({
        _id, equipmentId: eq._id, customerId: customer.id, ownerId: owner.id, equipment: { name: "Hold item" },
        customer: {}, owner: {}, startDate: new Date(), endDate: new Date(), days: 1, quantity: 1,
        unitPriceCents: 1, totalAmountCents: 1, currency: "usd", bookingStatus: "pending", paymentStatus: "unpaid",
        holdExpiresAt: new Date(Date.now() + 600_000), stripeSessionId: "cs_test_hold", createdAt: new Date(), updatedAt: new Date(),
      });
      const r = await h.call("PATCH", `/api/bookings/${_id}/status`, { token: admin.token, body: { status: "cancelled" } });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.bookingStatus, "cancelled");
      assert.equal(r.body.data.paymentStatus, "unpaid");
      assert.ok(gateway.expired.includes("cs_test_hold"));
    });

    it("validates input: unknown status, extra fields, bad and unknown ids", async () => {
      const id = await seedPaidBooking();
      assert.equal((await h.call("PATCH", `/api/bookings/${id}/status`, { token: admin.token, body: { status: "paid" } })).status, 400);
      assert.equal((await h.call("PATCH", `/api/bookings/${id}/status`, { token: admin.token, body: { status: "active", paymentStatus: "refunded" } })).status, 400);
      assert.equal((await h.call("PATCH", "/api/bookings/bad/status", { token: admin.token, body: { status: "active" } })).status, 400);
      assert.equal((await h.call("PATCH", `/api/bookings/${new ObjectId()}/status`, { token: admin.token, body: { status: "active" } })).status, 404);
    });

    it("admin list shows customer, owner, equipment and payment info", async () => {
      const r = await h.call("GET", "/api/bookings?limit=50", { token: admin.token });
      const row = r.body.data.items[0];
      for (const key of ["customer", "owner", "equipment", "totalAmount", "paymentStatus", "bookingStatus", "startDate", "endDate"]) {
        assert.ok(key in row, key);
      }
    });
  });
});
