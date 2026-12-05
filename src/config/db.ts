import dns from "node:dns";
import { MongoClient, ServerApiVersion, type Db } from "mongodb";

import { env } from "./env.js";

if (env.dnsServers.length > 0) dns.setServers(env.dnsServers);

const client = new MongoClient(env.mongodbUri, {
  serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true },
  serverSelectionTimeoutMS: 10_000,
});

let db: Db | null = null;

export async function connectDB(): Promise<Db> {
  if (db) return db;
  await client.connect();
  db = client.db(env.dbName);
  await db.command({ ping: 1 });
  console.log(`MongoDB connected (database: ${env.dbName})`);
  return db;
}

/** The shared client, for sessions/transactions. */
export function getMongoClient(): MongoClient {
  return client;
}

export function getDB(): Db {
  if (!db) throw new Error("Database not initialized. Call connectDB() first.");
  return db;
}

export async function pingDB(): Promise<boolean> {
  try {
    await getDB().command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}

export async function closeDB(): Promise<void> {
  await client.close();
  db = null;
}
