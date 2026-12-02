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
} as const;

export const isProduction = env.nodeEnv === "production";
