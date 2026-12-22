# Ecommerce Admin Backend

[![CI](https://github.com/arditvezaj/ecommerce-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/arditvezaj/ecommerce-backend/actions/workflows/ci.yml)

Production-oriented NestJS REST API for a Next.js ecommerce admin dashboard and a
React Native (Expo) customer shopping app.

- Admin API: `/auth`, `/products`, `/orders`, `/customers`, ... (staff users, permission-guarded)
- Store API: `/store/*` (customer accounts, catalog, cart, checkout, orders, wishlist,
  addresses, reviews, notifications, Expo push). See [docs/mobile-integration.md](docs/mobile-integration.md).

## Stack

- NestJS with strict TypeScript
- PostgreSQL + Prisma migrations
- JWT access tokens and rotating opaque refresh tokens
- Argon2 password hashing
- class-validator DTOs and global `ValidationPipe`
- Permission guards/decorators backed by role grants and user overrides
- Helmet, CORS, rate limiting, request IDs, structured request logs
- Swagger/OpenAPI at `/docs`
- Unit and e2e tests

## Setup

```bash
pnpm install
copy .env.example .env
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm start:dev
```

Docker:

```bash
docker compose up --build
```

Detailed database setup and continuation steps are in
[docs/database-and-next-steps.md](docs/database-and-next-steps.md).

Generate a static Swagger/OpenAPI contract:

```bash
pnpm run docs:openapi
```

The generated contract is written to `docs/openapi.json`. Runtime Swagger is
available at `/docs`, and raw JSON is available at `/docs-json`.

Seeded accounts all use `password123`:

- `admin@example.test`
- `manager@example.test`
- `worker@example.test`

Mobile (store) test customer: `customer@example.test` / `password123`.

## Frontend Integration

Set the existing Next.js admin dashboard to REST mode:

```bash
NEXT_PUBLIC_API_MODE=rest
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000
```

Protected routes require:

```http
Authorization: Bearer <accessToken>
```

Collections return:

```ts
{ data, meta: { page, pageSize, totalItems, totalPages } }
```

Errors return:

```ts
{ code, message, issues?, requestId? }
```

CSV exports return JSON:

```ts
{ content, filename, mimeType: 'text/csv' }
```

## Verification

```bash
pnpm run build
pnpm test --runInBand
pnpm run test:e2e
pnpm run lint
pnpm run docs:openapi
```

`pnpm run lint` is configured to fail on formatting and actionable code issues while leaving Prisma/mock `any` findings as warnings.
