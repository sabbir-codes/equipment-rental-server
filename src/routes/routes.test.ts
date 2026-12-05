import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Router } from "express";

import bookingRoutes from "./booking.routes.js";
import equipmentRoutes from "./equipment.routes.js";
import favoriteRoutes from "./favorite.routes.js";

interface Layer {
  name: string;
  route?: { path: string; methods: Record<string, boolean>; stack: { name: string }[] };
}

/** Ordered middleware/handler names that run for `METHOD path` on a router. */
function chain(router: Router, method: string, path: string): string[] {
  const names: string[] = [];
  for (const layer of router.stack as unknown as Layer[]) {
    if (!layer.route) {
      names.push(layer.name); // router-level middleware (router.use)
      continue;
    }
    if (layer.route.path === path && layer.route.methods[method.toLowerCase()]) {
      return [...names, ...layer.route.stack.map((s) => s.name)];
    }
  }
  throw new Error(`route not found: ${method} ${path}`);
}

describe("route protection wiring", () => {
  it("public equipment routes have no auth middleware", () => {
    assert.deepEqual(chain(equipmentRoutes, "GET", "/"), ["getEquipmentList"]);
    assert.deepEqual(chain(equipmentRoutes, "GET", "/featured"), ["getFeaturedEquipment"]);
  });

  it("equipment details requires authentication (any role)", () => {
    assert.deepEqual(chain(equipmentRoutes, "GET", "/:id"), ["verifyToken", "getEquipmentById"]);
  });

  it("every favorites route authenticates, then requires the customer role", () => {
    for (const [method, path] of [["GET", "/"], ["POST", "/"], ["DELETE", "/:equipmentId"]] as const) {
      const c = chain(favoriteRoutes, method, path);
      assert.deepEqual(c.slice(0, 2), ["verifyToken", "requireRole(customer)"], `${method} ${path}`);
    }
  });

  it("booking quote authenticates, then requires the customer role", () => {
    assert.deepEqual(chain(bookingRoutes, "POST", "/quote"), ["verifyToken", "requireRole(customer)", "postBookingQuote"]);
  });
});
