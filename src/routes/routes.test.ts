import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Router } from "express";

import analyticsRoutes from "./analytics.routes.js";
import bookingRoutes from "./booking.routes.js";
import equipmentRoutes from "./equipment.routes.js";
import favoriteRoutes from "./favorite.routes.js";
import userRoutes from "./user.routes.js";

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

  it("create and 'mine' require an owner", () => {
    assert.deepEqual(chain(equipmentRoutes, "POST", "/"), ["verifyToken", "requireRole(owner)", "postEquipment"]);
    assert.deepEqual(chain(equipmentRoutes, "GET", "/mine"), ["verifyToken", "requireRole(owner)", "getMyEquipment"]);
  });

  it("update and delete check role, then ownership of the item", () => {
    for (const [method, handler] of [["PATCH", "patchEquipment"], ["DELETE", "removeEquipment"]] as const) {
      assert.deepEqual(chain(equipmentRoutes, method, "/:id"), [
        "verifyToken",
        "requireRole(owner|admin)",
        "verifyEquipmentOwner",
        handler,
      ]);
    }
  });

  it("status moderation is admin-only", () => {
    assert.deepEqual(chain(equipmentRoutes, "PATCH", "/:id/status"), ["verifyToken", "requireRole(admin)", "patchEquipmentStatus"]);
  });

  it("'/mine' is registered before '/:id' so it isn't treated as an id", () => {
    const paths = (equipmentRoutes.stack as unknown as Layer[]).filter((l) => l.route).map((l) => l.route!.path);
    assert.ok(paths.indexOf("/mine") < paths.indexOf("/:id"));
  });

  it("admin routes authenticate, then require the admin role", () => {
    assert.deepEqual(chain(equipmentRoutes, "GET", "/admin"), ["verifyToken", "requireRole(admin)", "getAllEquipmentForAdmin"]);
    assert.deepEqual(chain(bookingRoutes, "PATCH", "/:id/status"), ["verifyToken", "requireRole(admin)", "patchBookingStatus"]);
    for (const [method, path] of [["GET", "/"], ["PATCH", "/:id/role"]] as const) {
      assert.deepEqual(chain(userRoutes, method, path).slice(0, 2), ["verifyToken", "requireRole(admin)"], `${method} ${path}`);
    }
  });

  it("analytics: admin stats are admin-only, owner stats are owner-only", () => {
    assert.deepEqual(chain(analyticsRoutes, "GET", "/admin"), ["verifyToken", "requireRole(admin)", "getAdminStats"]);
    assert.deepEqual(chain(analyticsRoutes, "GET", "/owner"), ["verifyToken", "requireRole(owner)", "getOwnerStats"]);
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

  it("booking routes: customer creates and lists own, owner lists rentals, admin lists all", () => {
    assert.deepEqual(chain(bookingRoutes, "POST", "/"), ["verifyToken", "requireRole(customer)", "postBooking"]);
    assert.deepEqual(chain(bookingRoutes, "GET", "/my"), ["verifyToken", "requireRole(customer)", "getMyBookings"]);
    assert.deepEqual(chain(bookingRoutes, "GET", "/owner"), ["verifyToken", "requireRole(owner)", "getOwnerBookings"]);
    assert.deepEqual(chain(bookingRoutes, "GET", "/"), ["verifyToken", "requireRole(admin)", "getAllBookings"]);
  });
});
