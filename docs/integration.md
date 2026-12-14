# Next.js Admin Integration

Set the frontend to REST mode and point it at the NestJS API:

```bash
NEXT_PUBLIC_API_MODE=rest
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000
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

- `admin@example.test` / `password123`
- `manager@example.test` / `password123`
- `worker@example.test` / `password123`
