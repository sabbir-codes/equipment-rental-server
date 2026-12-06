# EquipRent — Equipment Rental Platform (Server)

REST API for an equipment rental marketplace: owners list equipment, customers book and pay for it, and admins moderate listings, users and rentals.

This repository is the **Express + MongoDB backend**. The Next.js frontend lives in [equipment-rental-client](https://github.com/sabbir-codes/equipment-rental-client).

## Live URL & repositories

- **API:** https://equipment-rental-server-self.vercel.app (health check: [`/health`](https://equipment-rental-server-self.vercel.app/health))
- **Live site:** https://equipment-rental-client-seven.vercel.app
- **GitHub (server):** https://github.com/sabbir-codes/equipment-rental-server
- **GitHub (client):** https://github.com/sabbir-codes/equipment-rental-client

## Key features

- **JWT authentication with Better Auth:** tokens issued by the client's Better Auth JWT plugin are verified against its JWKS (`jose`). The user and **role are loaded from the database on every request** — roles sent by the client are never trusted.
- **Role-based access:** `verifyToken`, `verifyRenter`, `verifyOwner`, `verifyAdmin` middlewares, plus an ownership check so owners can only change their own equipment. Consistent `401` / `403` JSON errors.
- **Server-side search, filtering and sorting** for the public catalogue: search by name, category or location; filter by category, rental type, price range and availability; sort by newest or price; pagination.
- **Equipment management:** owners create listings (always *pending*), update and delete their own; admins approve or reject (with a reason), update and delete any listing.
- **Bookings with real availability:** amounts are calculated on the server (daily / weekly / monthly rates, partial periods rounded up); availability is checked per day against paid bookings and active checkout holds; bookings are created in a MongoDB transaction so concurrent requests can't oversell.
- **Stripe Checkout payments:** a pending booking and a Checkout Session are created together; a **signature-verified webhook** confirms payment and records the transaction in `payments`. Duplicate, out-of-order, failed and expired events are handled idempotently; admins can cancel paid rentals with an automatic refund.
- **Favorites** with duplicate prevention (unique index) and per-user ownership.
- **Analytics** computed live with MongoDB aggregations — admin: users, equipment, bookings, pending approvals, completed rentals, revenue, monthly bookings and revenue; owner: listings, completed rentals, total and monthly earnings (own data only).
- **Consistent data:** money stored as integer cents (the API returns decimal amounts), dates in UTC, indexes created on startup.

## Tech stack

Node.js · Express 5 · TypeScript · MongoDB (native driver) · jose (JWT/JWKS) · Stripe · Node's built-in test runner

## npm packages

| Package | Used for |
|---|---|
| `express` | HTTP server and routing |
| `mongodb` | Database driver (transactions, aggregations) |
| `jose` | Verifying Better Auth JWTs against the JWKS endpoint |
| `stripe` | Checkout Sessions, webhook signature verification, refunds |
| `cors` | Restricting browser access to the client's origin |
| `dotenv` | Loading environment variables |
| `typescript`, `tsx`, `@types/*` | TypeScript build and dev runner *(dev)* |

## Getting started

### Prerequisites
- Node.js 20+
- A MongoDB database that supports transactions (MongoDB Atlas works)
- The [client app](https://github.com/sabbir-codes/equipment-rental-client) running (it issues the JWTs and serves the JWKS)
- A Stripe account in **test mode** (and the Stripe CLI for local webhooks)

### 1. Install
```bash
npm install
```

### 2. Environment variables
Create `.env` in the project root (it is git-ignored):

```env
NODE_ENV=development
PORT=5000

MONGODB_URI=<your MongoDB connection string>        # same database as the client
DB_NAME=equipment_rental

CLIENT_URL=http://localhost:3000                     # allowed origin(s), comma-separated
JWKS_URL=http://localhost:3000/api/auth/jwks         # Better Auth JWKS on the client

STRIPE_SECRET_KEY=<sk_test_...>                      # optional at startup; payments return 503 without it
STRIPE_WEBHOOK_SECRET=<whsec_...>

# Optional: only if you see "querySrv ECONNREFUSED" locally
# DNS_SERVERS=8.8.8.8,1.1.1.1
```

### 3. Run
```bash
npm run dev     # http://localhost:5000  (check GET /health)
```

### 4. Stripe webhooks (local)
```bash
stripe listen --forward-to localhost:5000/api/payments/webhook
```
Put the `whsec_...` value it prints into `STRIPE_WEBHOOK_SECRET` and restart. In production, add a webhook endpoint for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and `checkout.session.expired`. Test card: `4242 4242 4242 4242`.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Start with auto-reload (tsx) |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run the compiled server |
| `npm run typecheck` | Type-check without emitting |
| `npm test` | Unit tests (no database needed) |
| `npm run test:api` | API tests against a throwaway database (`MONGODB_URI` required; the real database is never touched) |

## API overview

All responses use `{ success, message?, data }`. Protected routes need `Authorization: Bearer <JWT>`.

| Method & path | Access | Purpose |
|---|---|---|
| `GET /api/equipment` | Public | Approved equipment: `search`, `category`, `rentalType`, `availability`, `minPrice`, `maxPrice`, `sort`, `page`, `limit` |
| `GET /api/equipment/featured` | Public | 6 newest approved items |
| `GET /api/equipment/:id` | Signed in | Equipment details |
| `GET /api/equipment/mine` | Owner | Owner's listings |
| `POST /api/equipment` | Owner | Create listing (status always pending) |
| `PATCH /api/equipment/:id` · `DELETE /api/equipment/:id` | Owner of item, Admin | Update / delete |
| `GET /api/equipment/admin` | Admin | All equipment with status counts |
| `PATCH /api/equipment/:id/status` | Admin | Approve / reject |
| `GET /api/favorites` · `POST /api/favorites` · `DELETE /api/favorites/:equipmentId` | Customer | Favorites |
| `POST /api/bookings/quote` | Customer | Price + availability check |
| `POST /api/bookings` | Customer | Create a pending booking |
| `GET /api/bookings/my` | Customer | My rentals |
| `GET /api/bookings/owner` | Owner | Rentals of my equipment |
| `GET /api/bookings` · `PATCH /api/bookings/:id/status` | Admin | All rentals; start / complete / cancel (+refund) |
| `POST /api/payments/checkout` | Customer | Pending booking + Stripe Checkout Session |
| `GET /api/payments/session/:sessionId` | Customer | Verified payment status |
| `POST /api/payments/booking/:bookingId/cancel` | Customer | Cancel an unpaid checkout |
| `POST /api/payments/webhook` | Stripe (signed) | Payment events |
| `GET /api/users` · `PATCH /api/users/:id/role` | Admin | Users and role changes |
| `GET /api/analytics/admin` | Admin | Platform analytics |
| `GET /api/analytics/owner` | Owner | Owner analytics |

## Project structure

```
src/
  config/        env, MongoDB connection, collections + indexes, Stripe gateway
  middlewares/   auth (verifyToken + role checks), ownership, errors
  routes/        Express routers (+ *.apitest.ts API tests)
  controllers/   request/response handling
  services/      business logic and MongoDB queries
  validators/    query and body validation
  models/        document builders and API view mappers
  utils/         money (cents), dates (UTC), pricing, errors
```
