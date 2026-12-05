import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseEquipmentQuery } from "../validators/equipment-query.js";
import { buildFilter, categoriesMatching } from "./equipment.service.js";

const filterFor = (q: Record<string, unknown>) => buildFilter(parseEquipmentQuery(q));

describe("categoriesMatching", () => {
  it("matches by slug or display name, case-insensitively", () => {
    assert.deepEqual(categoriesMatching("photo"), ["photography"]);
    assert.deepEqual(categoriesMatching("TRANSPORT"), ["vehicles"]);
    assert.deepEqual(categoriesMatching("electronics"), ["electronics"]);
    assert.deepEqual(categoriesMatching("equipment").sort(), ["agriculture", "construction", "event", "photography"]);
    assert.deepEqual(categoriesMatching("drill"), []);
  });
});

describe("buildFilter", () => {
  it("always restricts the public catalogue to approved items", () => {
    assert.deepEqual(filterFor({}), { status: "approved" });
  });

  it("search covers title, location and matching categories", () => {
    const f = filterFor({ search: "photo" });
    assert.deepEqual(f.$or, [
      { name: { $regex: "photo", $options: "i" } },
      { location: { $regex: "photo", $options: "i" } },
      { category: { $in: ["photography"] } },
    ]);
  });

  it("search without a category match only checks title and location", () => {
    assert.equal(filterFor({ search: "drill" }).$or?.length, 2);
  });

  it("escapes regex metacharacters in search", () => {
    assert.deepEqual(filterFor({ search: "a.*(b" }).$or?.[0], { name: { $regex: "a\\.\\*\\(b", $options: "i" } });
  });

  it("combines search with every filter (AND), prices converted to cents", () => {
    const f = filterFor({ search: "lift", category: "construction", rentalType: "weekly", availability: "available", minPrice: "10.5", maxPrice: "200" });
    assert.equal(f.status, "approved");
    assert.equal(f.category, "construction");
    assert.equal(f.rentalType, "weekly");
    assert.deepEqual(f.availableQuantity, { $gt: 0 });
    assert.deepEqual(f.rentalPriceCents, { $gte: 1050, $lte: 20_000 });
    assert.ok(Array.isArray(f.$or));
  });

  it("availability=unavailable matches zero stock", () => {
    assert.deepEqual(filterFor({ availability: "unavailable" }).availableQuantity, { $lte: 0 });
  });
});
