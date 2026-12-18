# Next.js Admin Integration

Set the frontend to REST mode and point it at the NestJS API:

```bash
NEXT_PUBLIC_API_MODE=rest
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000
```

Every protected request must send:

```http
Authorization: Bearer <accessToken>
```

CSV exports return JSON so browser clients can download safely:

```ts
type ExportResponse = {
  content: string;
  filename: string;
  mimeType: 'text/csv';
};
```

Seeded users:

- `admin@ag-market.com` / `password123`
- `manager@ag-market.com` / `password123`
- `worker@ag-market.com` / `password123`
- `intern@ag-market.com` / `password123`
