import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseDateOnly } from "../utils/dates.js";
import { peakReservedUnits } from "./booking.service.js";

const d = (s: string) => parseDateOnly(s, "d");
const b = (start: string, end: string, quantity: number) => ({ startDate: d(start), endDate: d(end), quantity });
const range = (start: string, end: string) => ({ startDate: d(start), endDate: d(end) });

describe("peakReservedUnits (per-day availability)", () => {
  it("no bookings -> 0", () => {
    assert.equal(peakReservedUnits([], range("2026-12-01", "2026-12-05")), 0);
  });

  it("overlapping bookings add up on the shared days", () => {
    assert.equal(peakReservedUnits([b("2026-12-01", "2026-12-03", 1), b("2026-12-03", "2026-12-05", 2)], range("2026-12-01", "2026-12-05")), 3);
  });

  it("bookings that don't overlap each other don't add up", () => {
    assert.equal(peakReservedUnits([b("2026-12-01", "2026-12-02", 1), b("2026-12-04", "2026-12-05", 1)], range("2026-12-01", "2026-12-05")), 1);
  });

  it("back-to-back bookings (one ends the day before the next starts) don't add up", () => {
    assert.equal(peakReservedUnits([b("2026-12-01", "2026-12-02", 2), b("2026-12-03", "2026-12-04", 2)], range("2026-12-01", "2026-12-04")), 2);
  });

  it("only the requested range counts", () => {
    // Both overlap the wider period, but only one touches Dec 1-2.
    assert.equal(peakReservedUnits([b("2026-11-28", "2026-12-01", 1), b("2026-12-03", "2026-12-06", 1)], range("2026-12-01", "2026-12-02")), 1);
  });
});
