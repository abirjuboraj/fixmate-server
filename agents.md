# FixMate Server — Architecture Documentation (`agents.md`)

## 1. Project Overview

Express.js REST API for **FixMate**, a role-based repair-service platform
(customers, technicians, admins). It uses native ES modules, the official
MongoDB Node driver, and Stripe one-time payments.

Layering is intentionally simple:

```
route (auth/role guards) → controller (HTTP + business rules) → model (MongoDB queries)
```

There is **no separate service layer** and **no webhook processing**: checkout
sessions are created in `payment.controller.js` via `config/stripe.js`, and
payment verification calls the Stripe API directly from the success page flow
(`checkout.sessions.retrieve`). The frontend (Next.js) owns Better Auth and mints
a JWT via its `jwt()` plugin; this server verifies that token against Better
Auth's JWKS endpoint using `jose` and reads the role from the JWT payload.

---

## 2. Directory Structure

```text
fixmate-server/
├── api/
│   └── index.js                  # Vercel serverless entry (re-exports app)
├── config/
│   ├── db.js                     # MongoClient singleton: connectDB(), getDB(), getClient()
│   └── stripe.js                 # Lazy Stripe SDK initializer (STRIPE_SECRET_KEY)
├── middlewares/
│   ├── auth.middleware.js        # verifyToken / verifyCustomer / verifyTechnician / verifyAdmin
│   ├── error.middleware.js       # Centralized JSON error handler
│   └── not-found.middleware.js   # 404 handler
├── models/
│   ├── users.model.js            # user collection (lookup, role/profile updates)
│   ├── services.model.js         # services collection (search, approval, availability)
│   ├── booking.model.js          # bookings collection (create, filter, status/payment updates)
│   └── payment.model.js          # payments collection (insert, session lookup, lists/revenue)
├── routes/
│   ├── index.routes.js           # Mounts all /api sub-routers
│   ├── health.routes.js          # GET /api/health
│   ├── services.routes.js        # Public + technician service endpoints
│   ├── booking.routes.js         # Customer + technician booking endpoints
│   ├── payment.routes.js         # Checkout, verification, customer payment history
│   ├── user-profile.routes.js    # PATCH /api/user/profile
│   ├── users.routes.js           # Admin user management
│   ├── admin-services.routes.js  # Admin approval queue
│   ├── admin-booking.routes.js   # Admin all-bookings view
│   └── admin-transaction.routes.js # Admin payments + revenue
├── controllers/
│   ├── services.controller.js
│   ├── bookings.controller.js
│   ├── payment.controller.js
│   └── users.controller.js
├── utils/
│   ├── ApiError.js               # Standardized error class
│   └── asyncHandler.js           # Async controller wrapper → next(error)
├── app.js                        # Express app: DB middleware, CORS, JSON parsers, routes, errors
├── server.js                     # Local entry: dotenv + connectDB() + listen(PORT)
├── vercel.json                   # Rewrites all paths to /api/index.js
├── .env.example
└── package.json
```

---

## 3. File Responsibilities

### Configuration (`config/`)
- **`db.js`** — keeps one cached `MongoClient` / `Db`. `connectDB()` is called per
  request in `app.js` (and at startup in `server.js`), reviving the connection
  if the driver closed its topology. Models call `getDB()`.
- **`stripe.js`** — `getStripeInstance()` lazily creates the Stripe client from
  `STRIPE_SECRET_KEY`.

### Middleware (`middlewares/`)
- **`auth.middleware.js`** — reads the Bearer JWT, verifies it with `jose`'s
  `jwtVerify` against a cached `createRemoteJWKSet` pointing at
  `${BETTER_AUTH_URL || CLIENT_ORIGIN}/api/auth/jwks`. The JWT payload contains the
  Better Auth user (name, email, role, image, sub), so `req.user` is built directly
  from it — no session/user collection lookup. Invalid or expired tokens produce
  `401`. Exports `verifyToken`, `verifyCustomer`, `verifyTechnician`, `verifyAdmin`,
  `optionalAuth`.
- **`error.middleware.js`** — normalizes errors to `{ success, message, ... }`.
- **`not-found.middleware.js`** — 404s unmatched routes.

### Models (`models/`)
- Thin wrappers over MongoDB collections. No ORM.

### Controllers (`controllers/`)
- **`payment.controller.js`** — creates the Stripe Checkout session from a
  booking (server-side price/ownership checks), verifies the returned session,
  records the payment, and marks the booking as paid; also lists payments and
  admin revenue.
- **`bookings.controller.js`** — booking creation, customer list/cancel,
  technician list/status updates, admin list.
- **`services.controller.js`** — public search/details and technician CRUD.
- **`users.controller.js`** — admin user list/role change, profile update.

### Routes (`routes/`)
- `index.routes.js` mounts every sub-router under `/api`.
- See the endpoint table below.

### Application / Deployment
- **`app.js`** — DB connection middleware → CORS (`CLIENT_ORIGIN`) → JSON
  parsers → `/api` routes → 404 → error handler.
- **`server.js`** — local development/production entry point.
- **`api/index.js` + `vercel.json`** — serverless deployment: all requests are
  rewritten to the Express app.

---

## 4. API Endpoints

Base path: `/api`

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | public | Health check |
| GET | `/services` | public | Approved/available services, search + filters |
| GET | `/services/:id` | public | Service details |
| GET | `/services/own` | technician | Technician's own listings |
| POST | `/services` | technician | Create a service (pending approval) |
| PATCH | `/services/:id` | technician | Edit service |
| PATCH | `/services/:id/availability` | technician | Toggle availability |
| DELETE | `/services/:id` | technician | Delete service |
| POST | `/bookings` | customer | Request a repair |
| GET | `/bookings/own` | customer | Customer's bookings |
| PATCH | `/bookings/:id/cancel` | customer | Cancel a requested booking |
| GET | `/bookings/technician` | technician | Assigned requests |
| PATCH | `/bookings/:id/status` | technician | Accept / reject / start / complete |
| POST | `/payment/create-checkout-session` | customer | Stripe Checkout URL for a completed booking |
| GET | `/payment/verify-session` | customer | Verify paid session, save payment, mark booking paid |
| GET | `/payment/my-payments` | customer | Customer payment history |
| PATCH | `/user/profile` | authenticated | Update name / phone / area / bio / image |
| GET | `/admin/users` | admin | All users |
| PATCH | `/admin/users/:id/role` | admin | Change a user's role |
| GET | `/admin/services` | admin | All services (filter by `?status=`) |
| PATCH | `/admin/services/:id/approval` | admin | Approve / reject a service |
| GET | `/admin/bookings` | admin | All bookings (filter by `?status=`) |
| GET | `/admin/transactions` | admin | All payments + total revenue |

---

## 5. Setup & Running

```bash
npm install
cp .env.example .env   # fill in MongoDB, Stripe, CORS, DB_NAME
npm run dev            # nodemon (local)
npm start              # node server.js
```

Key dependencies: `express`, `mongodb`, `stripe`, `jose` (JWT/JWKS verification),
`cors`, `dotenv`, `jsonwebtoken`. Protected requests expect a JWT minted by the
frontend at `/api/auth/token`; the JWKS URL is derived from `BETTER_AUTH_URL` or
the first entry of `CLIENT_ORIGIN`.

Deployment: push to Vercel — `vercel.json` routes every request to
`api/index.js`, which exports the Express app.
