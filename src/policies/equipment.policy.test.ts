import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { EquipmentStatus } from "../constants/equipment.js";
import { makeUser } from "../test/helpers.js";
import { canManageEquipment, canViewEquipment } from "./equipment.policy.js";

const owner = makeUser("owner");
const item = (status: EquipmentStatus) => ({ status, owner: { id: owner.id, name: "O", email: "o@test.dev" } });

describe("canViewEquipment", () => {
  it("approved items are visible to every signed-in role", () => {
    for (const role of ["customer", "owner", "admin"] as const) {
      assert.equal(canViewEquipment(makeUser(role), item("approved")), true);
    }
  });

  it("pending/rejected items are hidden from customers and other owners", () => {
    for (const status of ["pending", "rejected"] as const) {
      assert.equal(canViewEquipment(makeUser("customer"), item(status)), false);
      assert.equal(canViewEquipment(makeUser("owner"), item(status)), false);
    }
  });

  it("pending/rejected items are visible to their owner and admins", () => {
    for (const status of ["pending", "rejected"] as const) {
      assert.equal(canViewEquipment(owner, item(status)), true);
      assert.equal(canViewEquipment(makeUser("admin"), item(status)), true);
    }
  });
});

describe("canManageEquipment", () => {
  it("owner can manage only their own listing", () => {
    assert.equal(canManageEquipment(owner, item("approved")), true);
    assert.equal(canManageEquipment(makeUser("owner"), item("approved")), false);
  });

  it("customer can never manage equipment, even with a matching id", () => {
    const customerWithSameId = makeUser("customer", owner.id);
    assert.equal(canManageEquipment(customerWithSameId, item("approved")), false);
  });

  it("admin can manage any listing", () => {
    assert.equal(canManageEquipment(makeUser("admin"), item("pending")), true);
  });
});
