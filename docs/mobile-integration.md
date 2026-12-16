# Mobile App (React Native / Expo) Integration

The customer-facing API lives under `/store/*`. It is separate from the admin
API: customers have their own accounts (`Customer` table), their own JWTs, and
cannot reach admin routes. Admin tokens are likewise rejected on `/store/*`.

The full contract is in `docs/openapi.json` (tags `store-*`) and at `/docs`.

## Configuration

```env
JWT_CUSTOMER_ACCESS_SECRET="long-random-secret"   # falls back to JWT_ACCESS_SECRET
EXPO_PUSH_ENABLED=true                            # off by default
EXPO_ACCESS_TOKEN=                                # only if Expo enhanced push security is on
```

On a physical device, `localhost` is the phone itself. Point the app at your
machine's LAN IP, for example `EXPO_PUBLIC_API_URL=http://192.168.1.20:4000`.
CORS does not apply to native requests. It only matters for Expo web, where
the web origin must be listed in `CORS_ORIGIN`.

Seeded test account: `customer@example.test` / `password123`.

## Auth

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/store/auth/register` | `{ name, email, password, phone? }` returns `{ customer, tokens }` |
| POST | `/store/auth/login` | `{ email, password }` returns `{ customer, tokens }` |
| POST | `/store/auth/refresh` | `{ refreshToken }` returns new tokens. The old refresh token stops working. |
| POST | `/store/auth/logout` | `{ refreshToken }` |
| GET / PATCH | `/store/auth/me` | Profile: `name`, `phone`, `avatarUrl` |
| POST | `/store/auth/me/avatar` | multipart field `file` (image) |
| POST | `/store/auth/change-password` | `{ currentPassword, newPassword }`. Other sessions are revoked; returns fresh tokens. |
| DELETE | `/store/auth/me` | `{ password }`. Deletes the account (required by the App Store and Play Store). Orders are kept. |

`tokens` is `{ accessToken, refreshToken, accessTokenExpiresAt }`. Store the
refresh token in `expo-secure-store` and refresh before `accessTokenExpiresAt`.
Refresh tokens rotate, and reusing an old one revokes the whole session. So
when several requests get a 401 at once, run a single refresh and let the
other requests wait for it.

Login, register and refresh are rate-limited (10 per minute per IP).

## Catalog (public)

- `GET /store/config`: store name and currency, active shipping methods (`price`, `estimatedDays`, `freeShippingThreshold`) and payment methods
- `GET /store/categories`: nested tree. `GET /store/categories/:idOrSlug`
- `GET /store/brands`, `GET /store/brands/:idOrSlug`
- `GET /store/products`: `search`, `categoryId` | `categorySlug` (includes subcategories), `brandId`, `minPrice`, `maxPrice`, `featured`, `inStock`, `sortField` (`newest` | `price` | `name`), `sortDirection`, `page`, `pageSize`
- `GET /store/products/:idOrSlug`: detail with variants, rating and related products
- `GET /store/products/:id/reviews`: approved reviews and rating distribution

`price` is the price actually charged (the discount price when there is one).
`onSale` tells whether a discount applies.

## Shopping (Bearer customer token)

- **Cart** is stored on the server, so it syncs across devices.
  - `GET /store/cart?couponCode=&shippingMethodId=` returns `{ items, summary }`. The summary holds subtotal, discount, tax, shipping and total, computed by the same code checkout uses.
  - `POST /store/cart/items` `{ productId, variantId?, quantity }`. `variantId` is required when the product has variants.
  - `PATCH` and `DELETE /store/cart/items/:id`, `DELETE /store/cart`.
  - `POST /store/cart/merge` `{ items: [...] }` merges a guest cart kept on the device into the server cart after login.
- **Coupons:** `POST /store/coupons/validate` `{ code }`
- **Checkout:** `POST /store/checkout` `{ addressId | shippingAddress, billingAddress?, shippingMethodId, paymentMethodId, couponCode?, note? }`. It re-prices the cart, reserves stock, records the coupon use, creates a `pending` order and clears the cart. Validation problems return 400 with an `issues[]` list. The request's `Accept-Language` (`sq`, `sr` or `en`) is saved on the order and sets the language of its invoice and confirmation email; the order response already includes `invoice`.
- **Orders:** `GET /store/orders`, `GET /store/orders/:id`, and `POST /store/orders/:id/cancel`. Cancelling is allowed while `canCancel` is true (pending, or processing and unpaid).
- **Invoices:** see [Invoices](#invoices) below.
- **Addresses:** CRUD on `/store/addresses`, plus `PATCH /store/addresses/:id/default`
- **Wishlist:** `GET /store/wishlist`, `POST /store/wishlist` `{ productId }`, `DELETE /store/wishlist/:productId`
- **Reviews:** `POST /store/products/:id/reviews` `{ rating, title?, comment }` creates a review in moderation (one per product). `GET /store/reviews/mine`
- **Notifications:**
  - `GET /store/notifications` includes `unreadCount`.
  - `GET /store/notifications/unread-count`.
  - `PATCH /store/notifications/:id/read`, `POST /store/notifications/read-all`, `DELETE /store/notifications/:id`.

## Invoices

Every order placed through `POST /store/checkout` gets an invoice **at order
time** (not at payment), and the customer is emailed an order confirmation with
the invoice PDF attached. Orders now carry:

```ts
invoice: { number: string; issuedAt: string; url: string } | null
// e.g. { number: "INV-000123", issuedAt: "2026-12-15T09:30:05.000Z",
//        url: "/store/orders/<id>/invoice" }
```

`null` means no invoice was issued (orders created outside the app, or a rare
failure right after checkout). Hide the invoice button then.

- `GET /store/orders/:id/invoice` (Bearer) returns `application/pdf` with
  `Content-Disposition: attachment; filename="invoice-<number>.pdf"`. It returns
  404 for orders that don't exist or belong to someone else, and 401 without a token.
- `POST /store/orders/:id/invoice/link` (Bearer) returns `{ url, expiresAt }`:
  an absolute URL that downloads the same PDF **without** the Authorization
  header, valid for **5 minutes**. Use it to open the PDF in the browser or share
  sheet. Request a fresh link each time; don't store it.

The invoice number and date never change. The PDF is generated from the stored
order, so totals match the order exactly. It is written in the order's language
(Serbian in Latin script). Cancelled and refunded orders keep their invoice,
which is marked CANCELLED / REFUNDED with a note (no separate credit note).

```ts
// Expo: open in the browser via a signed link
const { url } = (await api.post(`/store/orders/${order.id}/invoice/link`)).data;
await WebBrowser.openBrowserAsync(url);

// or download with the Bearer header and share
const file = FileSystem.cacheDirectory + `invoice-${order.invoice.number}.pdf`;
await FileSystem.downloadAsync(API_URL + order.invoice.url, file, {
  headers: { Authorization: `Bearer ${accessToken}` },
});
await Sharing.shareAsync(file, { mimeType: 'application/pdf' });
```

## Push notifications

Register the Expo token after login and whenever it changes:

```ts
const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
await api.post('/store/devices', { token, platform: Platform.OS });
// on logout:
await api.delete(`/store/devices/${encodeURIComponent(token)}`);
```

The customer gets an in-app notification plus a push when an order is placed
or its status changes (processing, shipped, delivered, cancelled, refunded).
The push `data` contains `{ module: 'orders', targetId: <orderId> }` for deep
linking. Tokens Expo reports as unregistered are removed automatically.

## Not included yet

- Payment capture: orders are created with `paymentStatus: pending`. A payment provider (Stripe, etc.) plugs in at the marked extension point in `src/store/checkout/checkout.service.ts`.
- Forgot-password and email verification. SMTP is now configured for order emails (`SMTP_*` in `.env`), so these can reuse `MailService`.
- Guest checkout: guests keep a cart on the device and merge it after login.
