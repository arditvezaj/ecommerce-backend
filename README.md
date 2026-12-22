# Ecommerce Backend

[![CI](https://github.com/arditvezaj/ecommerce-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/arditvezaj/ecommerce-backend/actions/workflows/ci.yml)

NestJS REST API that powers an e-commerce platform: an admin API for the [Next.js dashboard](https://github.com/arditvezaj/ecommerce-dashboard) and a store API for the [React Native shopping app](https://github.com/arditvezaj/ecommerce-app).

<!-- Screenshot: add docs/swagger.png (Swagger UI at /docs) here -->

## Live demo

Not deployed yet. Run it locally (see [Setup](#setup)) and open the interactive API docs at `http://localhost:3000/docs`.

## Features

**Admin API** (staff, permission-guarded)
- Products, categories, brands, media uploads and inventory
- Orders, customers, reviews, deals and coupons
- Taxes, shipping methods, payment methods and store settings
- Users, roles and per-user permission overrides
- Dashboard metrics, notifications and audit logs
- CSV exports

**Store API** (`/store/*`, customers)
- Sign-up, sign-in and customer accounts
- Catalog browsing, cart, wishlist and saved addresses
- Checkout that reserves stock, applies coupons, clears the cart and creates the order
- PDF invoices and order confirmation emails in the customer's language
- Order history, reviews, notifications and Expo push devices

## Stack

| Area | Choice |
| --- | --- |
| Framework | NestJS, strict TypeScript |
| Database | PostgreSQL with Prisma ORM and migrations |
| Auth | JWT access tokens, rotating opaque refresh tokens, Argon2 password hashing |
| Validation | class-validator DTOs with a global `ValidationPipe` |
| Security | Helmet, CORS, rate limiting (`@nestjs/throttler`) |
| Docs | Swagger / OpenAPI |
| Other | PDFKit (invoices), Nodemailer (email), Multer (uploads) |
| Tooling | Docker Compose, Jest, ESLint, GitHub Actions |

## Key decisions

- **Two APIs, one codebase.** Staff and customers have separate route groups (`/` and `/store/*`), auth flows and DTOs, but share the same services and database. This keeps the mobile app's API small without duplicating business logic.
- **Serializable transactions for checkout.** Checkout runs at `Serializable` isolation and retries on serialization conflicts. Two customers can't buy the last item or use the last coupon at the same time.
- **Invoices never block orders.** If generating an invoice fails, the order is still placed. Concurrent invoice requests for the same order resolve to a single invoice.
- **Permissions as data.** Each role has a set of `{ module, action }` grants, and a user can have allow or deny overrides on top. Guards and decorators check them on every admin route.
- **Rotating refresh tokens.** Refresh tokens are opaque, stored server-side and replaced on every use, so a leaked token stops working quickly.
- **Consistent response shapes.** Lists return `{ data, meta: { page, pageSize, totalItems, totalPages } }`, and errors return `{ code, message, issues?, requestId? }`. Both front ends parse the same format.
- **OpenAPI as the contract.** `pnpm docs:openapi` writes `docs/openapi.json`, which the dashboard and the app are built against.

## Setup

Requirements: Node.js 22, pnpm 10, and PostgreSQL (or Docker).

```bash
pnpm install
cp .env.example .env
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm start:dev
```

Or run everything with Docker:

```bash
docker compose up --build
```

Seeded accounts all use the password `password123`:

| Role | Email |
| --- | --- |
| Admin | `admin@example.test` |
| Manager | `manager@example.test` |
| Worker | `worker@example.test` |
| Store customer | `customer@example.test` |

To point the dashboard at this API, set `NEXT_PUBLIC_API_MODE=rest` and `NEXT_PUBLIC_API_BASE_URL=http://localhost:3000` in the dashboard. More detail is in [docs/integration.md](docs/integration.md), [docs/mobile-integration.md](docs/mobile-integration.md) and [docs/database-and-next-steps.md](docs/database-and-next-steps.md).

## Tests

```bash
pnpm test          # unit tests (Jest)
pnpm test:e2e      # end-to-end tests (needs a database)
pnpm lint
```

The unit suite has 132 tests across 21 files. It covers checkout (stock reservation, coupons, concurrency and retries), invoices, permissions and the main feature services. CI runs lint, typecheck and the unit tests on every push.
