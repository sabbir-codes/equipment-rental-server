import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ObjectId } from "mongodb";

import { makeUser, run } from "../test/helpers.js";
import type { EquipmentDoc } from "../types/equipment.js";
import { createVerifyEquipmentOwner } from "./ownership.js";

const owner = makeUser("owner");
const otherOwner = makeUser("owner");
const equipmentId = new ObjectId();
const equipment = {
  _id: equipmentId,
  name: "Excavator",
  status: "approved",
  ownerId: owner.id,
  owner: { name: owner.name, email: owner.email },
} as EquipmentDoc;

const verifyEquipmentOwner = createVerifyEquipmentOwner({
  findEquipment: async (id) => (id.equals(equipmentId) ? equipment : null),
});
const params = (id: string) => ({ params: { id } });

describe("verifyEquipmentOwner", () => {
  it("401 without an authenticated user", async () => {
    assert.equal((await run(verifyEquipmentOwner, params(equipmentId.toHexString()))).status, 401);
  });

  it("lets the owner manage their own equipment and exposes it on res.locals", async () => {
    const r = await run(verifyEquipmentOwner, { user: owner, ...params(equipmentId.toHexString()) });
    assert.equal(r.passed, true);
    assert.equal(r.res.locals.equipment, equipment);
  });

  it("403 when another owner tries to modify it", async () => {
    const r = await run(verifyEquipmentOwner, { user: otherOwner, ...params(equipmentId.toHexString()) });
    assert.equal(r.status, 403);
    assert.equal(r.message, "You can only manage your own equipment");
  });

  it("403 for a customer, even though they are signed in", async () => {
    const r = await run(verifyEquipmentOwner, { user: makeUser("customer"), ...params(equipmentId.toHexString()) });
    assert.equal(r.status, 403);
  });

  it("lets an admin manage any equipment", async () => {
    const r = await run(verifyEquipmentOwner, { user: makeUser("admin"), ...params(equipmentId.toHexString()) });
    assert.equal(r.passed, true);
  });

  it("404 for a missing item and 400 for an invalid id", async () => {
    assert.equal((await run(verifyEquipmentOwner, { user: owner, ...params(new ObjectId().toHexString()) })).status, 404);
    assert.equal((await run(verifyEquipmentOwner, { user: owner, ...params("abc") })).status, 400);
  });
});
