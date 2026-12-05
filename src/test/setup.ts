// Loaded before tests (node --import). Dummy config so modules can be imported
// without a real .env; no test connects to MongoDB or fetches the JWKS.
process.env.MONGODB_URI = "mongodb://127.0.0.1:1/test";
process.env.DB_NAME = "unit_tests";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.JWKS_URL = "http://localhost:3000/api/auth/jwks";
process.env.NODE_ENV = "test";
