import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ObjectId } from "mongodb";

import { newEquipmentDoc } from "../models/equipment.model.js";
import { startApiHarness, type TestUser } from "../test/api-harness.js";
import type { EquipmentStatus } from "../constants/equipment.js";

const harness = await startApiHarness();

describe("Favorites API", { skip: harness ? false : "no MongoDB configured" }, () => {
  const h = harness!;
  let alice: TestUser, bob: TestUser, owner: TestUser, admin: TestUser;
  let drill: string, tent: string, pendingItem: string;

  async function seedEquipment(name: string, status: EquipmentStatus) {
    const doc = newEquipmentDoc(
      {
        name, description: "Test equipment item.", category: "construction", location: "Dhaka",
        rentalPrice: 50, rentalType: "daily", availableQuantity: 1, condition: "Good",
        brand: "B", model: "M", image: "https://i.ibb.co/x/y.jpg", terms: "Standard terms.",
      },
      { id: owner.id, name: "Owner", email: "owner@test.dev" },
    );
    await h.db().collection("equipment").insertOne({ ...doc, status });
    return doc._id.toHexString();
  }

  const add = (u: TestUser, equipmentId: unknown, extra: object = {}) =>
    h.call("POST", "/api/favorites", { token: u.token, body: { equipmentId, ...extra } });
  const list = (u: TestUser) => h.call("GET", "/api/favorites", { token: u.token });
  const remove = (u: TestUser, id: string) => h.call("DELETE", `/api/favorites/${id}`, { token: u.token });
  const countRecords = (userId: string, equipmentId: string) =>
    h.db().collection("favorites").countDocuments({ userId, equipmentId: new ObjectId(equipmentId) });

  before(async () => {
    [alice, bob, owner, admin] = await Promise.all([
      h.createUser("customer", "Alice"),
      h.createUser("customer", "Bob"),
      h.createUser("owner"),
      h.createUser("admin"),
    ]);
    drill = await seedEquipment("Power Drill", "approved");
    tent = await seedEquipment("Event Tent", "approved");
    pendingItem = await seedEquipment("Pending Crane", "pending");
  });
  after(() => h.stop());

  describe("protection", () => {
    it("401 on every endpoint without a token", async () => {
      assert.equal((await h.call("GET", "/api/favorites")).status, 401);
      assert.equal((await h.call("POST", "/api/favorites", { body: { equipmentId: drill } })).status, 401);
      assert.equal((await h.call("DELETE", `/api/favorites/${drill}`)).status, 401);
    });

    it("403 for owners and admins (customers only)", async () => {
      for (const u of [owner, admin]) {
        assert.equal((await list(u)).status, 403);
        assert.equal((await add(u, drill)).status, 403);
        assert.equal((await remove(u, drill)).status, 403);
      }
    });
  });

  describe("add", () => {
    it("201 the first time; the record belongs to the authenticated customer", async () => {
      const r = await add(alice, drill);
      assert.equal(r.status, 201);
      assert.equal(r.body.message, "Added to favorites");
      assert.equal(await countRecords(alice.id, drill), 1);
    });

    it("duplicate add returns 200 and still leaves exactly one record", async () => {
      const r = await add(alice, drill);
      assert.equal(r.status, 200);
      assert.equal(r.body.message, "Already in favorites");
      assert.equal(await countRecords(alice.id, drill), 1);
    });

    it("concurrent duplicate adds still create exactly one record", async () => {
      const results = await Promise.all(Array.from({ length: 5 }, () => add(alice, tent)));
      assert.ok(results.every((r) => r.status === 200 || r.status === 201));
      assert.equal(results.filter((r) => r.status === 201).length, 1);
      assert.equal(await countRecords(alice.id, tent), 1);
    });

    it("cannot create a favorite on behalf of another user", async () => {
      const r = await add(alice, drill, { userId: bob.id });
      assert.equal(r.status, 400);
      assert.equal(await countRecords(bob.id, drill), 0);
    });

    it("400 for missing/invalid ids, 404 for unknown or unapproved equipment", async () => {
      assert.equal((await h.call("POST", "/api/favorites", { token: alice.token, body: {} })).status, 400);
      assert.equal((await add(alice, "not-an-id")).status, 400);
      assert.equal((await add(alice, new ObjectId().toHexString())).status, 404);
      assert.equal((await add(alice, pendingItem)).status, 404);
    });
  });

  describe("list", () => {
    it("returns only the current customer's favorites, newest first, with decimal prices", async () => {
      await add(bob, drill);
      const a = await list(alice);
      assert.equal(a.status, 200);
      assert.deepEqual(a.body.data.map((f: { equipment: { name: string } }) => f.equipment.name), ["Event Tent", "Power Drill"]);
      assert.equal(a.body.data[0].equipment.rentalPrice, 50);

      const b = await list(bob);
      assert.deepEqual(b.body.data.map((f: { equipment: { name: string } }) => f.equipment.name), ["Power Drill"]);
    });

    it("details reflect isFavorite per customer", async () => {
      const forBob = await h.call("GET", `/api/equipment/${tent}`, { token: bob.token });
      assert.equal(forBob.body.data.isFavorite, false);
      const forAlice = await h.call("GET", `/api/equipment/${tent}`, { token: alice.token });
      assert.equal(forAlice.body.data.isFavorite, true);
    });
  });

  describe("remove (ownership)", () => {
    it("a customer cannot remove someone else's favorite (404, record untouched)", async () => {
      assert.equal((await remove(bob, tent)).status, 404); // Alice's record, not Bob's
      assert.equal(await countRecords(alice.id, tent), 1);
    });

    it("removing Bob's copy of a shared item leaves Alice's intact", async () => {
      assert.equal((await remove(bob, drill)).status, 200);
      assert.equal(await countRecords(bob.id, drill), 0);
      assert.equal(await countRecords(alice.id, drill), 1);
    });

    it("owner of the record can remove it; removing again is 404", async () => {
      const r = await remove(alice, tent);
      assert.equal(r.status, 200);
      assert.equal(r.body.data.isFavorite, false);
      assert.equal((await remove(alice, tent)).status, 404);
    });

    it("400 for an invalid id", async () => {
      assert.equal((await remove(alice, "nope")).status, 400);
    });
  });
});
