// Loaded before API tests (npm run test:api). .env is loaded via --env-file-if-exists.
// API tests use a real MongoDB but ALWAYS a separate, throwaway database that is dropped afterwards.
process.env.NODE_ENV = "test";
if (process.env.TEST_MONGODB_URI) process.env.MONGODB_URI = process.env.TEST_MONGODB_URI;
process.env.DB_NAME = "equipment_rental_apitest";
process.env.CLIENT_URL ??= "http://localhost:3000";
// Replaced by the test's local JWKS stub before the app is imported.
process.env.JWKS_URL = "http://127.0.0.1:1/api/auth/jwks";
// Never call real Stripe from tests: no secret key (tests inject a fake gateway),
// and a known webhook secret so tests can sign events with Stripe's own helper.
process.env.STRIPE_SECRET_KEY = "";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_apitest_secret";
