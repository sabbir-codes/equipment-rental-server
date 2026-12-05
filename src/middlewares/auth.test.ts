import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { errors } from "jose";
import { ObjectId } from "mongodb";

import { bearer, makeUser, run } from "../test/helpers.js";
import { createVerifyToken, requireRole, verifyAdmin, verifyOwner, verifyRenter } from "./auth.js";

const userId = new ObjectId();
const dbUser = { _id: userId, name: "Real User", email: "real@test.dev", image: null, role: "customer" as const };

/** verifyToken with a fake verifier: "good" -> userId, anything else -> signature failure. */
const verifyToken = createVerifyToken({
  verifyJwt: async (token) => {
    if (token === "good") return userId.toHexString();
    if (token === "no-sub") return undefined;
    if (token === "bad-sub") return "not-an-object-id";
    if (token === "ghost") return new ObjectId().toHexString();
    if (token === "expired") throw new errors.JWTExpired("expired", {});
    if (token === "jwks-down") throw new TypeError("fetch failed");
    if (token === "jwks-timeout") throw new errors.JWKSTimeout();
    throw new errors.JWSSignatureVerificationFailed();
  },
  findUserById: async (id) => (id === userId.toHexString() ? dbUser : null),
});

describe("verifyToken (authentication)", () => {
  it("401 when the Authorization header is missing", async () => {
    const r = await run(verifyToken);
    assert.equal(r.status, 401);
    assert.equal(r.message, "Authentication required");
  });

  it("401 for a non-Bearer scheme or an empty token", async () => {
    assert.equal((await run(verifyToken, { headers: { authorization: "Basic good" } })).status, 401);
    assert.equal((await run(verifyToken, { headers: { authorization: "Bearer " } })).status, 401);
  });

  it("401 for an invalid signature or an expired token", async () => {
    assert.equal((await run(verifyToken, bearer("forged"))).status, 401);
    const expired = await run(verifyToken, bearer("expired"));
    assert.equal(expired.status, 401);
    assert.equal(expired.message, "Invalid or expired token");
  });

  it("401 when the token subject is missing or not a user id", async () => {
    assert.equal((await run(verifyToken, bearer("no-sub"))).status, 401);
    assert.equal((await run(verifyToken, bearer("bad-sub"))).status, 401);
  });

  it("401 when the user no longer exists", async () => {
    const r = await run(verifyToken, bearer("ghost"));
    assert.equal(r.status, 401);
    assert.equal(r.message, "User no longer exists");
  });

  it("503 when the JWKS cannot be fetched (network error or timeout)", async () => {
    assert.equal((await run(verifyToken, bearer("jwks-down"))).status, 503);
    assert.equal((await run(verifyToken, bearer("jwks-timeout"))).status, 503);
  });

  it("attaches the user with the role from the database", async () => {
    const r = await run(verifyToken, bearer("good"));
    assert.equal(r.passed, true);
    assert.deepEqual(r.req.user, {
      id: userId.toHexString(),
      name: "Real User",
      email: "real@test.dev",
      image: null,
      role: "customer",
    });
  });

  it("ignores any role or user sent by the client", async () => {
    const r = await run(verifyToken, {
      headers: { authorization: "Bearer good", "x-role": "admin" },
      body: { role: "admin", userId: "someone-else" },
    });
    assert.equal(r.req.user?.role, "customer");
    assert.equal(r.req.user?.id, userId.toHexString());
  });

  it("defaults a user without a stored role to customer", async () => {
    const noRole = createVerifyToken({
      verifyJwt: async () => userId.toHexString(),
      findUserById: async () => ({ ...dbUser, role: undefined }),
    });
    assert.equal((await run(noRole, bearer("x"))).req.user?.role, "customer");
  });
});

describe("role middlewares (authorization)", () => {
  const cases = [
    { name: "verifyRenter", mw: verifyRenter, allowed: "customer" },
    { name: "verifyOwner", mw: verifyOwner, allowed: "owner" },
    { name: "verifyAdmin", mw: verifyAdmin, allowed: "admin" },
  ] as const;

  for (const { name, mw, allowed } of cases) {
    describe(name, () => {
      it("401 when verifyToken has not authenticated the request", async () => {
        assert.equal((await run(mw)).status, 401);
      });

      it(`passes for role "${allowed}"`, async () => {
        assert.equal((await run(mw, { user: makeUser(allowed) })).passed, true);
      });

      for (const role of (["customer", "owner", "admin"] as const).filter((r) => r !== allowed)) {
        it(`403 for role "${role}"`, async () => {
          const r = await run(mw, { user: makeUser(role) });
          assert.equal(r.status, 403);
          assert.equal(r.message, "You don't have permission for this action");
        });
      }
    });
  }

  it("requireRole accepts any of several roles", async () => {
    const ownerOrAdmin = requireRole("owner", "admin");
    assert.equal((await run(ownerOrAdmin, { user: makeUser("owner") })).passed, true);
    assert.equal((await run(ownerOrAdmin, { user: makeUser("admin") })).passed, true);
    assert.equal((await run(ownerOrAdmin, { user: makeUser("customer") })).status, 403);
  });
});
