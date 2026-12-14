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
   http://localhost:3000/docs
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

- `admin@example.test`
- `manager@example.test`
- `worker@example.test`

## Generate Swagger/OpenAPI

Runtime docs:

```text
http://localhost:3000/docs
http://localhost:3000/docs-json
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
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000
```

## Recommended Continuation

1. Start the backend and log in through `/auth/login`.
2. Store the returned `accessToken` and send it as `Authorization: Bearer <token>`.
3. Use `/auth/refresh` before `accessTokenExpiresAt` to rotate refresh tokens.
4. Connect frontend service methods to the REST endpoints in `docs/openapi.json`.
5. Add database-backed e2e tests later with a disposable Postgres container for full CRUD verification.
