import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeUser } from "../test/helpers.js";
import { parseDateOnly, toDateOnly } from "../utils/dates.js";
import { fromCents, isValidCents, toCents } from "../utils/money.js";
import { calculateRentalTotalCents, rentalDays } from "../utils/pricing.js";
import { newBookingDoc, newPaymentDoc, toBookingView } from "./booking.model.js";
import { newEquipmentDoc, toEquipmentDetails, toEquipmentSummary } from "./equipment.model.js";

describe("money helpers", () => {
  it("converts to and from integer cents without float drift", () => {
    assert.equal(toCents(19.99), 1999);
    assert.equal(toCents(0.1 + 0.2), 30);
    assert.equal(fromCents(1999), 19.99);
    assert.equal(isValidCents(1999), true);
    assert.equal(isValidCents(19.99), false);
    assert.equal(isValidCents(-1), false);
  });
});

describe("date helpers", () => {
  it("parses YYYY-MM-DD as UTC midnight and round-trips", () => {
    const d = parseDateOnly("2026-12-24", "startDate");
    assert.equal(d.toISOString(), "2026-12-24T00:00:00.000Z");
    assert.equal(toDateOnly(d), "2026-12-24");
  });

  it("rejects malformed or impossible dates with 400", () => {
    for (const bad of ["24-12-2026", "2026-02-30", "", 20261224]) {
      assert.throws(() => parseDateOnly(bad, "startDate"), { statusCode: 400 });
    }
  });
});

describe("pricing", () => {
  const d = (s: string) => parseDateOnly(s, "d");
  it("counts days inclusively and rounds partial periods up", () => {
    assert.equal(rentalDays(d("2026-12-01"), d("2026-12-03")), 3);
    assert.deepEqual(calculateRentalTotalCents(18_000, "daily", 4, 2), { units: 4, totalCents: 144_000 });
    assert.deepEqual(calculateRentalTotalCents(30_000, "weekly", 8, 1), { units: 2, totalCents: 60_000 });
    assert.deepEqual(calculateRentalTotalCents(140_000, "monthly", 30, 1), { units: 1, totalCents: 140_000 });
  });
});

describe("equipment model", () => {
  const owner = makeUser("owner");
  const doc = newEquipmentDoc(
    {
      name: "Excavator", description: "d", category: "construction", location: "Dhaka",
      rentalPrice: 180.5, rentalType: "daily", availableQuantity: 2, condition: "Good",
      brand: "CAT", model: "320", image: "https://i.ibb.co/x.jpg", terms: "t",
    },
    owner,
  );

  it("new listings are pending, owned by the caller, priced in cents", () => {
    assert.equal(doc.status, "pending");
    assert.equal(doc.ownerId, owner.id);
    assert.equal(doc.rentalPriceCents, 18_050);
    assert.deepEqual(doc.owner, { name: owner.name, email: owner.email, image: null });
    assert.ok(doc.createdAt instanceof Date);
  });

  it("API views expose decimal prices and owner.id, never raw cents", () => {
    const summary = toEquipmentSummary(doc);
    assert.equal(summary.rentalPrice, 180.5);
    assert.equal(summary._id, doc._id.toHexString());
    assert.equal("rentalPriceCents" in summary, false);

    const details = toEquipmentDetails(doc, { isFavorite: true });
    assert.equal(details.owner.id, owner.id);
    assert.equal(details.isFavorite, true);
  });
});

describe("booking + payment models", () => {
  const owner = makeUser("owner");
  const customer = makeUser("customer");
  const equipment = newEquipmentDoc(
    {
      name: "Drone", description: "d", category: "photography", location: "Sylhet",
      rentalPrice: 300, rentalType: "weekly", availableQuantity: 1, condition: "New",
      brand: "DJI", model: "M3", image: "https://i.ibb.co/y.jpg", terms: "t",
    },
    owner,
  );
  const booking = newBookingDoc({
    equipment,
    customer,
    startDate: parseDateOnly("2026-12-10", "s"),
    endDate: parseDateOnly("2026-12-13", "e"),
    days: 4,
    quantity: 1,
    totalAmountCents: 30_000,
    contactNumber: "+8801712345678",
    deliveryAddress: "Dhaka",
  });

  it("stores customerId and ownerId and starts pending/unpaid (tracked separately)", () => {
    assert.equal(booking.customerId, customer.id);
    assert.equal(booking.ownerId, owner.id);
    assert.equal(booking.bookingStatus, "pending");
    assert.equal(booking.paymentStatus, "unpaid");
    assert.equal(booking.unitPriceCents, 30_000);
  });

  it("booking view uses YYYY-MM-DD dates and decimal amounts", () => {
    const view = toBookingView(booking);
    assert.equal(view.startDate, "2026-12-10");
    assert.equal(view.totalAmount, 300);
    assert.equal(view.customer.id, customer.id);
  });

  it("payment records copy ids and amount from the booking", () => {
    const payment = newPaymentDoc(booking, "cs_test_123");
    assert.equal(payment.bookingId, booking._id);
    assert.equal(payment.amountCents, 30_000);
    assert.equal(payment.status, "pending");
    assert.equal(payment.ownerId, owner.id);
  });
});
