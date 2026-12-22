# AG Market Backend

[![CI](https://github.com/arditvezaj/ecommerce-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/arditvezaj/ecommerce-backend/actions/workflows/ci.yml)

Production-oriented NestJS REST API for the AG Market admin dashboard (Next.js) and
the AG Market shopping app (React Native / Expo).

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

- `admin@ag-market.com` (Administrator)
- `manager@ag-market.com` (Manager)
- `worker@ag-market.com` (Worker)
- `intern@ag-market.com` (Intern, read-only)

Mobile (store) test customer: `customer@ag-market.com` / `password123`.

## Frontend Integration

Set the existing Next.js admin dashboard to REST mode:

```bash
NEXT_PUBLIC_API_MODE=rest
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000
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
{ code, errorKey, message, issues?, requestId? }
```

`message` and `issues` (field validation, checkout problems) are in the language of the request's `Accept-Language` header: Albanian (`sq`), English (`en`), German (`de`) or Serbian (`sr`, Latin script), with English for anything else. `errorKey` (e.g. `brand.notFound`) is the same in every language, for clients that react to a specific error. All texts live in `src/common/i18n/messages.ts`: throw with `new NotFoundException(err('brand.notFound'))` and translate other customer-facing text with `t()`.

CSV exports return JSON:

```ts
{ content, filename, mimeType: 'text/csv' }
```

## Production

1. Copy `.env.example` to `.env.production` and set at least `POSTGRES_PASSWORD`,
   `JWT_ACCESS_SECRET`, `JWT_CUSTOMER_ACCESS_SECRET`, `TOTP_ENCRYPTION_KEY`,
   `PUBLIC_BASE_URL`, `CORS_ORIGIN`, `DASHBOARD_URL`, SMTP and Stripe, plus
   `ADMIN_EMAIL` and `ADMIN_PASSWORD` for the first administrator. The API
   refuses to start with missing or example secrets.
2. `docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build`
   migrates, creates roles, settings and the first administrator (see
   `scripts/bootstrap.ts`), and starts the API, Redis and a nightly backup.
3. Put a TLS proxy in front of `127.0.0.1:4000`, set `TRUST_PROXY=1`, and copy
   `./backups` to another machine.

Health checks: `GET /health/live` and `/health/ready` (database). Background
jobs (stock digest, alerts, cart reminders) run inside the API; with several
instances each run happens once. Optional: `S3_*` for image storage,
`REDIS_URL` for shared rate limits, `SENTRY_DSN` for error reports.

### Cloud (Supabase + Render)

`render.yaml` runs the API on Render, with the database and images on Supabase.

1. In Supabase, create a project (Frankfurt), turn the **Data API** off (the
   tables have no row-level security), create a public Storage bucket named
   `uploads` and an S3 access key.
2. In Render, create a Blueprint from this repository and enter:
   - `DATABASE_URL`: the **Session pooler** string (port 5432) followed by
     `?schema=public&sslmode=require&connection_limit=5`
   - `PUBLIC_BASE_URL`: the API's Render address
   - `CORS_ORIGIN` and `DASHBOARD_URL`: the dashboard's address
   - `S3_ENDPOINT`: `https://<ref>.storage.supabase.co/storage/v1/s3`
   - `S3_PUBLIC_URL`: `https://<ref>.supabase.co/storage/v1/object/public/uploads`
   - `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
3. For an empty database, also set `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Add SMTP
   and Stripe variables when they are ready.

Each deploy of `main` waits for CI, then runs `scripts/predeploy.sh`
(migrations and bootstrap). Never run `db:seed`, `migrate reset` or the
database tests against the cloud database: they add demo data or delete rows.

## Verification

```bash
pnpm run build
pnpm test --runInBand
pnpm run test:e2e
pnpm run lint
pnpm run docs:openapi
```

`pnpm run lint` is configured to fail on formatting and actionable code issues while leaving Prisma/mock `any` findings as warnings.
