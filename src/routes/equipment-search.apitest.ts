import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { Category, EquipmentStatus, RentalType } from "../constants/equipment.js";
import { newEquipmentDoc } from "../models/equipment.model.js";
import { startApiHarness } from "../test/api-harness.js";

const harness = await startApiHarness();

type Seed = [name: string, category: Category, location: string, price: number, type: RentalType, qty: number, status?: EquipmentStatus];
const catalogue: Seed[] = [
  ["Mirrorless Camera Kit", "photography", "Dhaka", 45, "daily", 4],
  ["Cinema Drone", "photography", "Sylhet", 300, "weekly", 0],
  ["Hydraulic Excavator", "construction", "Dhaka", 180, "daily", 2],
  ["Concrete Mixer", "construction", "Chattogram", 40, "daily", 0],
  ["Delivery Van", "vehicles", "Sylhet", 520, "weekly", 1],
  ["Utility Tractor", "agriculture", "Rajshahi", 1400, "monthly", 3],
  ["Stage Lighting Package", "event", "Dhaka", 750, "weekly", 2],
  ["Hidden Photo Booth", "photography", "Dhaka", 60, "daily", 5, "pending"],
];

describe("All Equipment search & filters (API)", { skip: harness ? false : "no MongoDB configured" }, () => {
  const h = harness!;
  const names = async (qs: string) => {
    const r = await h.call("GET", `/api/equipment${qs}`);
    assert.equal(r.status, 200, `${qs}: ${JSON.stringify(r.body)}`);
    return r.body.data.items.map((i: { name: string }) => i.name);
  };

  before(async () => {
    const docs = catalogue.map(([name, category, location, rentalPrice, rentalType, availableQuantity, status = "approved"], i) => {
      const d = newEquipmentDoc(
        { name, description: "Well-maintained equipment.", category, location, rentalPrice, rentalType, availableQuantity, condition: "Good", brand: "B", model: "M", image: "https://i.ibb.co/x/y.jpg", terms: "Standard terms." },
        { id: "owner-1", name: "Owner", email: "o@test.dev" },
      );
      return { ...d, status, createdAt: new Date(Date.UTC(2026, 0, 1 + i)) }; // later rows are newer
    });
    await h.db().collection("equipment").insertMany(docs);
  });
  after(() => h.stop());

  it("search by title", async () => {
    assert.deepEqual(await names("?search=excavator"), ["Hydraulic Excavator"]);
  });

  it("search by category name or slug (new)", async () => {
    assert.deepEqual((await names("?search=photography")).sort(), ["Cinema Drone", "Mirrorless Camera Kit"]);
    assert.deepEqual(await names("?search=transport"), ["Delivery Van"]);
    assert.deepEqual(await names("?search=AGRI"), ["Utility Tractor"]);
  });

  it("search by location still works", async () => {
    assert.deepEqual((await names("?search=sylhet")).sort(), ["Cinema Drone", "Delivery Van"]);
  });

  it("never returns unapproved items, even when they match", async () => {
    assert.ok(!(await names("?search=photo")).includes("Hidden Photo Booth"));
  });

  it("filter by category and by availability", async () => {
    assert.deepEqual((await names("?category=construction")).sort(), ["Concrete Mixer", "Hydraulic Excavator"]);
    assert.deepEqual((await names("?availability=unavailable")).sort(), ["Cinema Drone", "Concrete Mixer"]);
    assert.equal((await names("?availability=available")).length, 5);
  });

  it("combines search + category + availability + price + sort", async () => {
    assert.deepEqual(await names("?search=dhaka&availability=available&sort=price_asc"), ["Mirrorless Camera Kit", "Hydraulic Excavator", "Stage Lighting Package"]);
    assert.deepEqual(await names("?search=photo&category=photography&availability=available"), ["Mirrorless Camera Kit"]);
    assert.deepEqual(await names("?category=construction&availability=available&minPrice=100"), ["Hydraulic Excavator"]);
    assert.deepEqual(await names("?search=photography&category=construction"), [], "search and category filter must both match");
  });

  it("sorts on the backend: newest, price low-high, price high-low", async () => {
    assert.deepEqual((await names("?sort=newest")).slice(0, 2), ["Stage Lighting Package", "Utility Tractor"]);
    assert.deepEqual((await names("?sort=price_asc&limit=3")), ["Concrete Mixer", "Mirrorless Camera Kit", "Hydraulic Excavator"]);
    assert.deepEqual((await names("?sort=price_desc&limit=2")), ["Utility Tractor", "Stage Lighting Package"]);
  });

  it("pagination metadata reflects the filtered total", async () => {
    const r = await h.call("GET", "/api/equipment?category=photography&limit=1&page=2");
    assert.deepEqual(r.body.data.meta, { page: 2, limit: 1, total: 2, totalPages: 2 });
  });

  it("invalid filters are rejected safely with 400 and a clear message", async () => {
    for (const qs of ["?category=boats", "?availability=soon", "?sort=random", "?minPrice=abc", "?minPrice=500&maxPrice=50", "?page=0"]) {
      const r = await h.call("GET", `/api/equipment${qs}`);
      assert.equal(r.status, 400, qs);
      assert.equal(r.body.success, false);
      assert.equal(typeof r.body.message, "string");
    }
  });

  it("hostile input is treated as plain text or ignored", async () => {
    assert.deepEqual(await names("?search=.*"), []);
    assert.deepEqual(await names(`?search=${encodeURIComponent("Camera Kit$")}`), []);
    assert.equal((await names("?status=pending&ownerId=x")).length, 7, "unknown params can't widen the query");
    const far = await h.call("GET", "/api/equipment?page=999999999");
    assert.equal(far.status, 200);
    assert.deepEqual(far.body.data.items, []);
  });
});
