import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseEquipmentQuery } from "./equipment-query.js";

const parse = (q: Record<string, unknown>) => parseEquipmentQuery(q);
const rejects = (q: Record<string, unknown>, message: RegExp) =>
  assert.throws(() => parse(q), (e: { statusCode?: number; message?: string }) => e.statusCode === 400 && message.test(e.message ?? ""));

describe("parseEquipmentQuery", () => {
  it("applies defaults for an empty query", () => {
    assert.deepEqual(parse({}), {
      search: undefined, category: undefined, rentalType: undefined, availability: undefined,
      minPrice: undefined, maxPrice: undefined, sort: "newest", page: 1, limit: 9,
    });
  });

  it("accepts every valid filter together", () => {
    assert.deepEqual(
      parse({ search: "  drill ", category: "construction", rentalType: "daily", availability: "available", minPrice: "10", maxPrice: "99.5", sort: "price_asc", page: "2", limit: "12" }),
      { search: "drill", category: "construction", rentalType: "daily", availability: "available", minPrice: 10, maxPrice: 99.5, sort: "price_asc", page: 2, limit: 12 },
    );
  });

  it("400 for unknown enum values", () => {
    rejects({ category: "boats" }, /Invalid category/);
    rejects({ rentalType: "hourly" }, /Invalid rentalType/);
    rejects({ availability: "soon" }, /Invalid availability/);
    rejects({ sort: "random" }, /Invalid sort/);
  });

  it("400 for bad numbers and impossible price ranges", () => {
    rejects({ minPrice: "abc" }, /Invalid minPrice/);
    rejects({ maxPrice: "-1" }, /Invalid maxPrice/);
    rejects({ minPrice: "Infinity" }, /Invalid minPrice/);
    rejects({ minPrice: "500", maxPrice: "50" }, /cannot be greater/);
    rejects({ page: "0" }, /Invalid page/);
    rejects({ page: "1.5" }, /Invalid page/);
    rejects({ limit: "0" }, /Invalid limit/);
  });

  it("clamps oversized limit and page instead of hitting the database with them", () => {
    assert.equal(parse({ limit: "500" }).limit, 24);
    assert.equal(parse({ page: "999999999" }).page, 10_000);
  });

  it("trims and caps search; ignores blank values", () => {
    assert.equal(parse({ search: "x".repeat(300) }).search?.length, 100);
    assert.equal(parse({ search: "   " }).search, undefined);
    assert.equal(parse({ category: "" }).category, undefined);
  });

  it("uses the first value when a parameter is repeated", () => {
    assert.equal(parse({ category: ["event", "boats"] }).category, "event");
  });

  it("ignores unknown parameters", () => {
    assert.deepEqual(parse({ ownerId: "x", status: "pending", $where: "1" }), parse({}));
  });
});
