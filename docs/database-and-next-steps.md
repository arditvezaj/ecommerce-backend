# Database And Next Steps

## Option 1: Run Everything With Docker

1. Create an environment file:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Start Postgres and the API:

   ```powershell
   docker compose up --build
   ```

3. Open Swagger:

   ```text
   http://localhost:4000/docs
   ```

The Docker API service runs migrations and seed data automatically.

## Option 2: Run Postgres Yourself

1. Start or create a PostgreSQL database.

2. Set `DATABASE_URL` in `.env`:

   ```env
   DATABASE_URL="postgresql://ecommerce:ecommerce@localhost:5432/ecommerce_admin?schema=public"
   ```

3. Generate Prisma Client:

   ```powershell
   pnpm db:generate
   ```

4. Create/apply the database migration:

   ```powershell
   pnpm db:migrate
   ```

5. Seed roles, users, sample catalog, inventory, order, settings, and notifications:

   ```powershell
   pnpm db:seed
   ```

6. Start the API:

   ```powershell
   pnpm start:dev
   ```

## Seeded Users

All seeded users use `password123`.

- `admin@ag-market.com` (Administrator)
- `manager@ag-market.com` (Manager)
- `worker@ag-market.com` (Worker)
- `intern@ag-market.com` (Intern, read-only)
- `customer@ag-market.com` (mobile app customer with order history, wishlist and cart)

## Demo Data

`pnpm db:seed` builds a demo company, **AG Market** (Prishtinë, prices in EUR), from
`prisma/seed-data.ts`. All content (products, categories, customers, reviews,
order timelines, notifications) is in Albanian, and every email uses `ag-market.com`:

- 13 staff across all roles (including one suspended and one deactivated account)
- 4 warehouses (one inactive), 6 parent categories with 18 subcategories, 11 brands
- 49 products with size/color variants, photos, discounts, and edge cases (draft, archived, out of stock, low stock, untracked gift card)
- 90 customers with addresses across Kosovo (XK), Albania (AL) and North Macedonia (MK)
- About 480 orders over the last 150 days, covering every status, coupon usage, Black Friday and holiday peaks, and full timelines
- A consistent stock ledger: product and variant stock equals the warehouse inventory, which equals the last stock movement
- Reviews in every moderation state, wishlists, carts, push tokens, notifications, staff logins and an audit trail
- Coupons, tax rules, shipping and payment methods (some active, some inactive)

Dates are relative to the day you seed, so the 7d/30d/90d dashboard ranges are
always populated. Catalog and reference data are upserted on every run. Order
history is generated only once (skipped if `ORD-1002` exists), so re-running the
seed, which Docker does on every start, is safe. To regenerate the history,
reset the database with `pnpm prisma migrate reset`.

## Generate Swagger/OpenAPI

Runtime docs:

```text
http://localhost:4000/docs
http://localhost:4000/docs-json
```

Static OpenAPI JSON:

```powershell
pnpm run docs:openapi
```

This writes:

```text
docs/openapi.json
```

## Frontend Environment

Set the Next.js admin dashboard to REST mode:

```env
NEXT_PUBLIC_API_MODE=rest
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000
```

## Recommended Continuation

1. Start the backend and log in through `/auth/login`.
2. Store the returned `accessToken` and send it as `Authorization: Bearer <token>`.
3. Use `/auth/refresh` before `accessTokenExpiresAt` to rotate refresh tokens.
4. Connect frontend service methods to the REST endpoints in `docs/openapi.json`.
5. Run the database tests against a throwaway database (never one you need:
   they create and delete rows):

```bash
DATABASE_URL=<url> pnpm db:deploy && DATABASE_URL=<url> pnpm db:seed
TEST_DATABASE_URL=<url> pnpm test:e2e --runInBand
```
