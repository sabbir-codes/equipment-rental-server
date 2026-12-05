import "dotenv/config";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT) || 5000,
  mongodbUri: required("MONGODB_URI"),
  dbName: required("DB_NAME"),
  // Comma-separated list, e.g. "http://localhost:3000,https://app.example.com"
  clientUrls: required("CLIENT_URL")
    .split(",")
    .map((url) => url.trim().replace(/\/$/, ""))
    .filter(Boolean),
  // Stripe (test keys in development). Optional at startup: payment endpoints return 503 without them.
  stripeSecretKey: process.env.STRIPE_SECRET_KEY?.trim() || null,
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET?.trim() || null,
  // Better Auth JWKS endpoint on the Next.js app, e.g. http://localhost:3000/api/auth/jwks.
  // Its origin is also the JWT issuer and audience (Better Auth's default).
  jwksUrl: required("JWKS_URL"),
  // Optional, comma-separated. Only needed when the local resolver can't do SRV lookups
  // for mongodb+srv:// URIs (querySrv ECONNREFUSED), e.g. "8.8.8.8,1.1.1.1".
  dnsServers: (process.env.DNS_SERVERS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
} as const;

export const isProduction = env.nodeEnv === "production";

/** Public URL of the Next.js app (first CLIENT_URL), used for Stripe redirect URLs. */
export const clientAppUrl = env.clientUrls[0]!;
