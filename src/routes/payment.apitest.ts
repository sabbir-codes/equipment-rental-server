import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import { ObjectId } from "mongodb";
import Stripe from "stripe";

import type { CheckoutSession, PaymentGateway } from "../config/stripe.js";
import { newEquipmentDoc } from "../models/equipment.model.js";
import { startApiHarness, type TestUser } from "../test/api-harness.js";

const harness = await startApiHarness();
const WEBHOOK_SECRET = "whsec_apitest_secret";
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** In-memory stand-in for Stripe's API (no network). Webhook signatures stay real. */
class FakeStripe implements PaymentGateway {
  sessions = new Map<string, CheckoutSession & { params?: Stripe.Checkout.SessionCreateParams }>();
  refunds: string[] = [];
  failNextCreate = false;
  private n = 0;

  async createCheckoutSession(params: Stripe.Checkout.SessionCreateParams) {
    if (this.failNextCreate) {
      this.failNextCreate = false;
      throw new Error("Stripe is down");
    }
    const id = `cs_test_${++this.n}${Date.now()}`;
    const session = {
      id, object: "checkout.session", url: `https://checkout.stripe.com/c/pay/${id}`, status: "open",
      payment_status: "unpaid", amount_total: params.line_items![0]!.price_data!.unit_amount!,
      currency: params.line_items![0]!.price_data!.currency, payment_intent: null, params,
    } as unknown as CheckoutSession & { params: Stripe.Checkout.SessionCreateParams };
    this.sessions.set(id, session);
    return { id, url: session.url };
  }
  async retrieveCheckoutSession(id: string) {
    const s = this.sessions.get(id);
    if (!s) throw new Error("No such session");
    return s;
  }
  async expireCheckoutSession(id: string) {
    const s = this.sessions.get(id)!;
    if (s.status === "complete") throw new Error("Session already completed");
    s.status = "expired";
  }
  async refundPaymentIntent(id: string) {
    this.refunds.push(id);
  }
  /** Simulates the customer paying on Stripe's page. */
  pay(id: string) {
    const s = this.sessions.get(id)!;
    Object.assign(s, { status: "complete", payment_status: "paid", payment_intent: `pi_${id.slice(8)}` });
    return s;
  }
}

describe("Stripe payments", { skip: harness ? false : "no MongoDB configured" }, () => {
  const h = harness!;
  const stripe = new FakeStripe();
  let alice: TestUser, bob: TestUser, owner: TestUser;
  let item: string; // 1 unit, $120.25/day

  let evtCounter = 0;
  function signedEvent(type: string, session: Partial<CheckoutSession> & { id: string }, eventId = `evt_${++evtCounter}`) {
    const payload = JSON.stringify({ id: eventId, object: "event", type, data: { object: { object: "checkout.session", ...session } } });
    return { payload, signature: Stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET }) };
  }
  async function deliver(payload: string, signature?: string) {
    const res = await fetch(`${h.baseUrl}/api/payments/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(signature ? { "Stripe-Signature": signature } : {}) },
      body: payload,
    });
    return { status: res.status, body: (await res.json()) as { data?: { result: string }; message?: string } };
  }
  const send = (type: string, session: Partial<CheckoutSession> & { id: string }, eventId?: string) => {
    const e = signedEvent(type, session, eventId);
    return deliver(e.payload, e.signature);
  };

  const checkoutBody = (start: number, end: number, quantity = 1, extra: object = {}) => ({
    equipmentId: item, startDate: day(start), endDate: day(end), quantity,
    contactNumber: "+8801712345678", deliveryAddress: "House 1, Road 2, Dhaka", ...extra,
  });
  const checkout = (u: TestUser, b: object) => h.call("POST", "/api/payments/checkout", { token: u.token, body: b });
  const booking = (id: string) => h.db().collection("bookings").findOne({ _id: new ObjectId(id) });
  const payment = (sessionId: string) => h.db().collection("payments").findOne({ stripeSessionId: sessionId });

  before(async () => {
    const { setPaymentGateway } = await import("../config/stripe.js");
    setPaymentGateway(stripe);
    [alice, bob, owner] = await Promise.all([h.createUser("customer", "Alice"), h.createUser("customer", "Bob"), h.createUser("owner")]);
    const doc = newEquipmentDoc(
      {
        name: "Drone", description: "Test equipment item.", category: "photography", location: "Dhaka",
        rentalPrice: 120.25, rentalType: "daily", availableQuantity: 1, condition: "Good",
        brand: "DJI", model: "M3", image: "https://i.ibb.co/x/y.jpg", terms: "Standard terms.",
      },
      { id: owner.id, name: "Owner", email: "owner@test.dev" },
    );
    await h.db().collection("equipment").insertOne({ ...doc, status: "approved" });
    item = doc._id.toHexString();
  });
  beforeEach(() => h.db().collection("bookings").deleteMany({}));
  after(() => h.stop());

  describe("checkout", () => {
    it("401 without a token, 403 for non-customers", async () => {
      assert.equal((await h.call("POST", "/api/payments/checkout", { body: checkoutBody(5, 6) })).status, 401);
      assert.equal((await checkout(owner, checkoutBody(5, 6))).status, 403);
    });

    it("rejects client-supplied amounts; nothing is created", async () => {
      const r = await checkout(alice, checkoutBody(5, 6, 1, { totalAmount: 1 }));
      assert.equal(r.status, 400);
      assert.equal(await h.db().collection("bookings").countDocuments(), 0);
    });

    it("creates a pending booking, a Stripe session for the server-calculated amount, and a pending payment", async () => {
      const r = await checkout(alice, checkoutBody(5, 7)); // 3 days x $120.25 = $360.75
      assert.equal(r.status, 201);
      assert.match(r.body.data.url, /^https:\/\/checkout\.stripe\.com\//);

      const b = await booking(r.body.data.bookingId);
      assert.equal(b?.bookingStatus, "pending");
      assert.equal(b?.paymentStatus, "unpaid");
      assert.equal(b?.totalAmountCents, 36_075);
      assert.equal(b?.stripeSessionId, r.body.data.sessionId);

      const params = stripe.sessions.get(r.body.data.sessionId)!.params!;
      assert.equal(params.line_items![0]!.price_data!.unit_amount, 36_075);
      assert.equal(params.metadata!.bookingId, r.body.data.bookingId);
      assert.match(params.success_url!, /\/payment\/success\?session_id=\{CHECKOUT_SESSION_ID\}$/);
      const minutes = (params.expires_at! * 1000 - Date.now()) / 60_000;
      assert.ok(minutes > 30 && minutes < 32, `session expires in ${minutes} min`);
      assert.ok(b!.holdExpiresAt.getTime() > params.expires_at! * 1000, "hold outlives the Stripe session");

      const p = await payment(r.body.data.sessionId);
      assert.equal(p?.status, "pending");
      assert.equal(p?.amountCents, 36_075);
      assert.equal(p?.customerId, alice.id);
      assert.equal(p?.ownerId, owner.id);
    });

    it("if Stripe fails, returns 502 and releases the hold", async () => {
      stripe.failNextCreate = true;
      const r = await checkout(alice, checkoutBody(5, 6));
      assert.equal(r.status, 502);
      const b = await h.db().collection("bookings").findOne({ customerId: alice.id });
      assert.equal(b?.bookingStatus, "cancelled");
      assert.equal((await checkout(bob, checkoutBody(5, 6))).status, 201, "units are free again");
    });
  });

  describe("webhook security", () => {
    it("400 without a signature, with a wrong secret, or with a tampered payload", async () => {
      const e = signedEvent("checkout.session.completed", { id: "cs_x", payment_status: "paid" });
      assert.equal((await deliver(e.payload)).status, 400);

      const forged = Stripe.webhooks.generateTestHeaderString({ payload: e.payload, secret: "whsec_attacker" });
      assert.equal((await deliver(e.payload, forged)).status, 400);

      const tampered = e.payload.replace('"paid"', '"paid" ');
      const r = await deliver(tampered, e.signature);
      assert.equal(r.status, 400);
      assert.equal(r.body.message, "Invalid Stripe signature");
    });

    it("the success redirect alone never confirms a booking", async () => {
      const r = await checkout(alice, checkoutBody(10, 10));
      const status = await h.call("GET", `/api/payments/session/${r.body.data.sessionId}`, { token: alice.token });
      assert.equal(status.status, 200);
      assert.equal(status.body.data.booking.paymentStatus, "unpaid");
      assert.equal(status.body.data.booking.bookingStatus, "pending");
    });
  });

  describe("successful payment", () => {
    it("checkout.session.completed (paid) confirms the booking and records the transaction", async () => {
      const r = await checkout(alice, checkoutBody(12, 13));
      const session = stripe.pay(r.body.data.sessionId);
      const w = await send("checkout.session.completed", session);
      assert.equal(w.status, 200);
      assert.equal(w.body.data?.result, "confirmed");

      const b = await booking(r.body.data.bookingId);
      assert.equal(b?.bookingStatus, "confirmed");
      assert.equal(b?.paymentStatus, "paid");
      assert.equal(b?.holdExpiresAt, null);

      const p = await payment(session.id);
      assert.equal(p?.status, "succeeded");
      assert.equal(p?.stripePaymentIntentId, session.payment_intent);
      assert.equal(p?.amountCents, 24_050);
      assert.ok(p?.paidAt instanceof Date);
    });

    it("duplicate deliveries (same or new event id) are acknowledged and change nothing", async () => {
      const r = await checkout(alice, checkoutBody(15, 15));
      const session = stripe.pay(r.body.data.sessionId);
      await send("checkout.session.completed", session, "evt_dup");
      const firstPaidAt = (await payment(session.id))?.paidAt;

      const again = await send("checkout.session.completed", session, "evt_dup");
      const resent = await send("checkout.session.async_payment_succeeded", session);
      assert.equal(again.status, 200);
      assert.match(again.body.data!.result, /duplicate/);
      assert.match(resent.body.data!.result, /duplicate/);

      assert.equal(await h.db().collection("payments").countDocuments({ stripeSessionId: session.id }), 1);
      assert.deepEqual((await payment(session.id))?.paidAt, firstPaidAt);
      assert.equal((await booking(r.body.data.bookingId))?.bookingStatus, "confirmed");
    });

    it("concurrent duplicate deliveries still produce one consistent result", async () => {
      const r = await checkout(alice, checkoutBody(17, 17));
      const session = stripe.pay(r.body.data.sessionId);
      const results = await Promise.all(Array.from({ length: 4 }, () => send("checkout.session.completed", session)));
      assert.ok(results.every((x) => x.status === 200));
      assert.equal((await booking(r.body.data.bookingId))?.paymentStatus, "paid");
      assert.equal(await h.db().collection("payments").countDocuments({ stripeSessionId: session.id }), 1);
    });

    it("the status endpoint reconciles from Stripe if the webhook hasn't arrived yet", async () => {
      const r = await checkout(alice, checkoutBody(19, 19));
      stripe.pay(r.body.data.sessionId); // paid on Stripe, no webhook delivered
      const s = await h.call("GET", `/api/payments/session/${r.body.data.sessionId}`, { token: alice.token });
      assert.equal(s.body.data.booking.paymentStatus, "paid");
      assert.equal(s.body.data.payment.status, "succeeded");
      assert.equal(s.body.data.payment.amount, 120.25);
    });

    it("a confirmed booking holds its units", async () => {
      const r = await checkout(alice, checkoutBody(21, 22));
      await send("checkout.session.completed", stripe.pay(r.body.data.sessionId));
      assert.equal((await checkout(bob, checkoutBody(22, 23))).status, 409);
    });
  });

  describe("failed, cancelled and expired payments", () => {
    it("completed-but-unpaid waits; async_payment_failed then cancels and releases units", async () => {
      const r = await checkout(alice, checkoutBody(25, 25));
      const pending = { ...stripe.sessions.get(r.body.data.sessionId)!, status: "complete" as const, payment_status: "unpaid" as const };
      const w1 = await send("checkout.session.completed", pending);
      assert.equal(w1.body.data?.result, "awaiting asynchronous payment");
      assert.equal((await booking(r.body.data.bookingId))?.bookingStatus, "pending");

      const w2 = await send("checkout.session.async_payment_failed", pending);
      assert.equal(w2.body.data?.result, "failed");
      const b = await booking(r.body.data.bookingId);
      assert.equal(b?.bookingStatus, "cancelled");
      assert.equal(b?.paymentStatus, "failed");
      assert.equal((await payment(pending.id))?.status, "failed");
      assert.equal((await checkout(bob, checkoutBody(25, 25))).status, 201, "units released");
    });

    it("a late failure event never downgrades a paid booking", async () => {
      const r = await checkout(alice, checkoutBody(27, 27));
      const session = stripe.pay(r.body.data.sessionId);
      await send("checkout.session.completed", session);
      await send("checkout.session.async_payment_failed", session);
      await send("checkout.session.expired", session);
      const b = await booking(r.body.data.bookingId);
      assert.equal(b?.paymentStatus, "paid");
      assert.equal(b?.bookingStatus, "confirmed");
      assert.equal((await payment(session.id))?.status, "succeeded");
    });

    it("checkout.session.expired cancels the booking; repeats are no-ops", async () => {
      const r = await checkout(alice, checkoutBody(29, 29));
      const session = { ...stripe.sessions.get(r.body.data.sessionId)!, status: "expired" as const };
      assert.equal((await send("checkout.session.expired", session)).body.data?.result, "expired");
      assert.match((await send("checkout.session.expired", session)).body.data!.result, /duplicate/);
      const b = await booking(r.body.data.bookingId);
      assert.equal(b?.bookingStatus, "cancelled");
      assert.equal(b?.paymentStatus, "unpaid");
      assert.equal((await payment(session.id))?.status, "expired");
    });

    it("cancel endpoint expires the session and frees units; other customers get 404", async () => {
      const r = await checkout(alice, checkoutBody(31, 31));
      assert.equal((await h.call("POST", `/api/payments/booking/${r.body.data.bookingId}/cancel`, { token: bob.token })).status, 404);
      const c = await h.call("POST", `/api/payments/booking/${r.body.data.bookingId}/cancel`, { token: alice.token });
      assert.equal(c.status, 200);
      assert.equal(c.body.data.bookingStatus, "cancelled");
      assert.equal(stripe.sessions.get(r.body.data.sessionId)!.status, "expired");
      assert.equal((await checkout(bob, checkoutBody(31, 31))).status, 201);
    });

    it("cancelling an already-paid booking changes nothing", async () => {
      const r = await checkout(alice, checkoutBody(33, 33));
      await send("checkout.session.completed", stripe.pay(r.body.data.sessionId));
      const c = await h.call("POST", `/api/payments/booking/${r.body.data.bookingId}/cancel`, { token: alice.token });
      assert.equal(c.body.data.paymentStatus, "paid");
      assert.equal(c.body.data.bookingStatus, "confirmed");
    });
  });

  describe("edge cases", () => {
    it("events for unknown sessions and unrelated event types are acknowledged and ignored", async () => {
      assert.match((await send("checkout.session.completed", { id: "cs_not_ours", payment_status: "paid" })).body.data!.result, /unknown session/);
      assert.match((await send("customer.created", { id: "cus_1" })).body.data!.result, /ignored: customer.created/);
    });

    it("payment after a lapsed hold: confirmed if units are free, refunded if they were taken", async () => {
      // Lapsed but still free -> confirmed
      const r1 = await checkout(alice, checkoutBody(35, 35));
      await h.db().collection("bookings").updateOne({ _id: new ObjectId(r1.body.data.bookingId) }, { $set: { bookingStatus: "cancelled", holdExpiresAt: null } });
      assert.equal((await send("checkout.session.completed", stripe.pay(r1.body.data.sessionId))).body.data?.result, "confirmed (after lapsed hold)");

      // Lapsed and taken by someone else -> refund
      const r2 = await checkout(alice, checkoutBody(37, 37));
      await h.db().collection("bookings").updateOne({ _id: new ObjectId(r2.body.data.bookingId) }, { $set: { bookingStatus: "cancelled", holdExpiresAt: null } });
      const taken = await checkout(bob, checkoutBody(37, 37));
      await send("checkout.session.completed", stripe.pay(taken.body.data.sessionId));
      const session = stripe.pay(r2.body.data.sessionId);
      const w = await send("checkout.session.completed", session);
      assert.equal(w.body.data?.result, "refunded: units no longer available");
      assert.ok(stripe.refunds.includes(session.payment_intent as string));
      const b = await booking(r2.body.data.bookingId);
      assert.equal(b?.paymentStatus, "refunded");
      assert.equal(b?.bookingStatus, "cancelled");
      assert.equal((await payment(session.id))?.status, "refunded");
    });

    it("status endpoint: only the booking's customer can read it; ids are validated", async () => {
      const r = await checkout(alice, checkoutBody(39, 39));
      assert.equal((await h.call("GET", `/api/payments/session/${r.body.data.sessionId}`, { token: bob.token })).status, 404);
      assert.equal((await h.call("GET", "/api/payments/session/not-a-session", { token: alice.token })).status, 400);
    });

    it("503 when Stripe isn't configured", async () => {
      const { setPaymentGateway } = await import("../config/stripe.js");
      setPaymentGateway(null);
      try {
        const r = await checkout(alice, checkoutBody(41, 41));
        assert.equal(r.status, 503);
        assert.equal(await h.db().collection("bookings").countDocuments({ customerId: alice.id, startDate: new Date(`${day(41)}T00:00:00Z`) }), 0);
      } finally {
        setPaymentGateway(stripe);
      }
    });
  });
});
