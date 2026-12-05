import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { ObjectId } from "mongodb";

import type { Role } from "../constants/roles.js";

export interface TestUser {
  id: string;
  role: Role;
  token: string;
}

const listen = (server: Server) =>
  new Promise<string>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );

/**
 * Boots the real Express app against the throwaway test DB, with a local JWKS stub
 * standing in for Better Auth so the real verifyToken middleware runs unchanged.
 */
export async function startApiHarness() {
  if (!process.env.MONGODB_URI || process.env.MONGODB_URI.includes("127.0.0.1:1")) {
    return null; // no database configured -> caller skips
  }

  // 1. JWKS stub (plays Better Auth's /api/auth/jwks)
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "EdDSA", use: "sig" };
  const jwksServer = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  const jwksOrigin = await listen(jwksServer);
  process.env.JWKS_URL = `${jwksOrigin}/api/auth/jwks`;

  // Test files run in parallel processes: give each its own throwaway database.
  process.env.DB_NAME = `equipment_rental_${process.pid}_apitest`;

  // 2. App + DB (imported only now, so env.ts picks up the stub URL and DB name)
  const { connectDB, closeDB, getDB } = await import("../config/db.js");
  const { ensureIndexes } = await import("../config/collections.js");
  const { default: app } = await import("../app.js");

  const db = await connectDB();
  if (!db.databaseName.endsWith("_apitest")) throw new Error(`Refusing to run API tests against "${db.databaseName}"`);
  await db.dropDatabase();
  await ensureIndexes();

  const appServer = createServer(app);
  const baseUrl = await listen(appServer);

  const sign = (sub: string, key: CryptoKey = privateKey) =>
    new SignJWT({})
      .setProtectedHeader({ alg: "EdDSA", kid: "test-key" })
      .setSubject(sub)
      .setIssuer(jwksOrigin)
      .setAudience(jwksOrigin)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(key);

  async function createUser(role: Role, name = `Test ${role}`): Promise<TestUser> {
    const _id = new ObjectId();
    await getDB()
      .collection("user")
      .insertOne({ _id, name, email: `${_id.toHexString()}@test.dev`, image: null, role, createdAt: new Date(), updatedAt: new Date() });
    return { id: _id.toHexString(), role, token: await sign(_id.toHexString()) };
  }

  async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const res = await fetch(baseUrl + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  }

  async function stop() {
    await getDB().dropDatabase();
    await closeDB();
    appServer.close();
    jwksServer.close();
  }

  return { baseUrl, call, createUser, db: getDB, stop };
}
