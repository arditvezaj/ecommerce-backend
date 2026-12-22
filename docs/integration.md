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

## Store operations (admin endpoints)

Request fields are in [openapi.json](openapi.json). All of these need a staff
Bearer token; the permission is in brackets. Lists answer `{ data, meta }`
unless noted. Enum values are lower-case (`partially_refunded`).

### Permissions

Three modules were added to `effectivePermissions`: `reports`, `support` and
`content`. Gift cards use `coupons`, returns and shipments use `orders`,
suppliers, purchase orders, transfers and counts use `inventory`.

### Signing in

- `POST /auth/login` takes an optional `twoFactorCode` (authenticator or
  recovery code). With two-factor on, a login without it answers 401
  `auth.twoFactorRequired`, a wrong one 401 `auth.twoFactorInvalid`.
- `GET /auth/2fa` → `{ enabled, enabledAt, recoveryCodesLeft }`;
  `POST /auth/2fa/setup` → `{ secret, otpauthUrl }` (show as a QR code);
  `POST /auth/2fa/enable` `{ code }` → `{ enabled, recoveryCodes }` (shown once);
  `POST /auth/2fa/disable` `{ password, code }`. `POST /users/:id/reset-2fa`
  [users:manage] helps someone who lost their phone; users have `twoFactorEnabled`.
- `POST /auth/forgot-password` `{ email }` always answers `{ success: true }`.
  The email links to `<DASHBOARD_URL>/reset-password?token=…`; that page calls
  `POST /auth/reset-password` `{ token, password }` (400 `auth.linkInvalid`).

### Orders

New fields: `refundedTotal`, `giftCardTotal`, `loyaltyDiscount`, `amountDue`,
`awaitingApproval`, `assignedTo`, `shipments[]`, `refunds[]`, `returns[]`,
`source`, `disputeStatus`; items have `discountTotal`, `costPrice`,
`refundedQuantity`. `paymentStatus` can be `partially_refunded`. List filters:
`awaitingApproval`, `assignedToId`, `source`, `from`, `to`.

| Endpoint | Notes |
| --- | --- |
| `POST /orders` [create] | Phone order: `customerId` or `name` + contact, `items`, `shippingAddress`, methods. Offline payment only. |
| `PATCH /orders/:id` [update] | `items` (complete new list), `shippingAddress`, `shippingMethodId`. Re-prices and moves stock. |
| `POST /orders/:id/mark-paid` [update] | `{ reference?, note? }`; cash or bank transfer received. `PATCH /orders/:id/status` also takes `paymentReceived`. |
| `POST /orders/:id/approve` [approve] | Orders over the approval threshold can't be processed before this (409 `order.approvalRequired`). |
| `PATCH /orders/:id/assignee` [update] | `{ userId }` or `{ userId: null }`. |
| `POST /orders/:id/refunds` [approve] | `{ items?: [{ orderItemId, quantity }], amount?, includeShipping?, restock?, reason? }` → `{ refund, order }`. `POST /orders/:id/refund` still refunds everything. |
| `GET /orders/:id/refunds/:refundId/credit-note` | PDF. |
| `GET /orders/:id/packing-slip?shipmentId=` | PDF. |
| `POST /orders/:id/shipments` [update] | `{ items?, carrier?, trackingNumber?, trackingUrl? }`; without items, everything left. The order becomes `shipped` with the last parcel. |
| `PATCH /orders/:id/shipments/:shipmentId` [update] | `{ status: shipped \| delivered \| failed, … }`. |

**Returns** `/returns` (filters `status`, `orderId`), `GET /returns/:id`:
`requested` → `POST :id/approve` or `:id/reject` `{ note? }` → `:id/receive`
`{ restock? }` → `:id/refund` `{ amount?, includeShipping? }`.

### Catalog, stock and delivery

- Products: `barcode`, `weightGrams`, `taxClass`, `translations`
  (`{ "de": { "name", "description", … } }`), variants `barcode`. Categories: `translations`.
- `POST /products/import?dryRun=true` (multipart `file`, CSV) →
  `{ dryRun, total, created, updated, errors: [{ row, sku, message }] }`.
  The product export's headers are accepted; stock is set only for products without options.
- `/shipping-zones` CRUD [shipping]: `{ name, countries, cities?, active?, rates: [{ shippingMethodId, price, minWeightGrams?, maxWeightGrams?, estimatedDays? }] }`.
  A method with any rate is offered only where one matches; without rates its base price applies everywhere.
- `/suppliers` CRUD; `/purchase-orders`: create (draft), `PATCH`, `POST :id/order`,
  `:id/receive` `{ items?: [{ itemId, quantity }], updateCostPrices? }`, `:id/cancel`.
- `/stock-transfers`: list, create `{ fromWarehouseId, toWarehouseId, items, note? }`.
- `/stocktakes`: create `{ warehouseId }`, `PATCH :id/counts` `{ counts: [{ itemId, counted }] }`,
  `POST :id/complete` books the differences, `:id/cancel`. One open count per warehouse.

### Marketing and customers

- Deals: `perCustomerLimit`, `firstOrderOnly`, `productIds`, `categoryIds`.
- `/gift-cards` [coupons]: create `{ amount, recipientEmail?, recipientName?, message?, expiresAt? }` →
  includes `code` **once** and `emailed`; `GET :id` has `transactions`; `PATCH` `{ active?, expiresAt? }`.
- `GET /customers/:id/points` → `{ points, history }`; `POST` `{ points, note }` (negative takes away).
- `POST /reviews/:id/reply` `{ reply }` (empty removes it); reviews have `images`, `reply`, `repliedAt`.

### Support and content

- `/support/tickets` [support]: filters `status` (`open`, `waiting_customer`, `closed`),
  `assignedToId`, `customerId`; `GET :id` has `messages[]` (`staffId` null = customer), `order`;
  `POST :id/messages` `{ message }`; `PATCH :id` `{ status?, assignedToId? }`.
- `/faqs` [content]: plain array; `{ question, answer, topic?, translations?, displayOrder?, active? }`.
- `/pages` [content]: plain array; `{ slug, title, body (Markdown), translations?, published? }`.
  Editing the title or body of a published page raises its `version`. The app expects the slugs `terms` and `privacy`.

### Settings

`taxMode` (`PRODUCT` uses each product's rate, `DESTINATION` the tax rules of
the delivery country, matched by `taxClass`), `returnWindowDays` (0 = no
returns), `abandonedCartEnabled`, `abandonedCartHours`, `loyaltyEnabled`,
`loyaltyPointsPerUnit`, `loyaltyPointValue`, `referralPoints`.
`orderApprovalThreshold` and `lowStockDigestEnabled` now take effect. Tax rules have `taxClass`.

### Reports [reports]

`GET /reports/sales|profit|tax|coupons?from=YYYY-MM-DD&to=YYYY-MM-DD` →
`{ from, to, data, totals }`; default the last 30 days, at most two years (400
`report.invalidRange`); sales takes `groupBy=day|week|month`. `GET /reports/inventory` →
`{ asOf, data, totals }`. `POST /reports/export` `{ report, from?, to?, groupBy? }` → the usual CSV answer.
Days are UTC and orders count by the day they were placed.
