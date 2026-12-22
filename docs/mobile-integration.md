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

Seeded test account: `customer@ag-market.com` / `password123`.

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
| POST | `/store/auth/forgot-password` | `{ email }` → always `200 { success: true }`. See [Password reset](#password-reset). |
| POST | `/store/auth/reset-password` | `{ email, code, newPassword }` or `{ token, newPassword }` → `{ customer, tokens }` |
| POST | `/store/auth/verify-email` | `{ code }` (Bearer) or `{ token }` (no auth) → `{ customer }`. See [Email verification](#email-verification). |
| POST | `/store/auth/resend-verification` | Bearer → `{ success: true, emailVerified: boolean }` |

`tokens` is `{ accessToken, refreshToken, accessTokenExpiresAt }`. Store the
refresh token in `expo-secure-store` and refresh before `accessTokenExpiresAt`.
Refresh tokens rotate, and reusing an old one revokes the whole session. So
when several requests get a 401 at once, run a single refresh and let the
other requests wait for it.

Login, register, refresh, reset-password and verify-email are rate-limited
(10 per minute per IP); forgot-password and resend-verification send email
and allow 5 per minute per IP.

The `customer` object (login, register, refresh, reset, `/store/auth/me`):

```ts
{ id, email, name, phone: string | null, avatarUrl: string | null,
  status: 'active', emailVerified: boolean, createdAt: string }
```

### Password reset

1. `POST /store/auth/forgot-password` `{ email }` → `200 { success: true }`,
   whether or not the address has an account (it never reveals that). Active
   accounts get an email, in the request's `Accept-Language`, with a
   **6-digit code** and a button linking to
   `agmarket://reset-password?token=<token>` (base from `APP_DEEP_LINK_BASE`).
2. The user either types the code, or taps the link (handle the route with
   Expo Router/Linking and read `token` from the query):
   - `POST /store/auth/reset-password` `{ email, code, newPassword }`
   - `POST /store/auth/reset-password` `{ token, newPassword }`

   `newPassword`: 8–128 characters (same as register). Success:
   `200 { customer, tokens }`. Every other session is revoked; store the new
   tokens and the user is signed in. A reset also marks the email verified.

Rules: code and link expire after **30 minutes** and work once; requesting a
new email revokes the previous code and link (at most one email per minute
per account, extra requests are silently dropped). After **5 wrong codes**
the code stops working (the link still works, or request a new email).

Errors (400): `auth.codeInvalid` (wrong, expired, used, locked code, or
unknown email: indistinguishable on purpose), `auth.linkInvalid` (bad token),
`auth.codeOrTokenRequired`, or validation `issues[]`.

### Email verification

- Register sends a verification email (same design: 6-digit code + button to
  `agmarket://verify-email?token=<token>`). Registration still succeeds and
  returns tokens; `customer.emailVerified` is `false`. Unverified customers
  can browse, use the cart and **check out** (the default; a deployment can
  set `CHECKOUT_REQUIRES_VERIFIED_EMAIL=true`, then `POST /store/checkout`
  answers `403 auth.emailNotVerified`).
- `POST /store/auth/verify-email` `{ code }` with the Bearer token, or
  `{ token }` from the link without auth → `200 { customer }` with
  `emailVerified: true`. Repeating it once verified is harmless (also a
  second tap on the same link). `{ code }` without a Bearer token → 401.
- `POST /store/auth/resend-verification` (Bearer) → `{ success: true,
  emailVerified: false }`, or `{ success: true, emailVerified: true }` without
  sending when already verified. Within a minute of the last email:
  `429 auth.resendTooSoon` (the message says how many seconds to wait).
- Code and link live **24 hours**, single use, 5 wrong codes per code.
- Verifying attaches the customer's earlier [guest orders](#guest-checkout).

Customers that existed before verification was added (and seeded ones) count
as verified. Without SMTP configured nothing is sent; outside production the
server log prints the code and link so the flows can be tested locally.

## Catalog (public)

- `GET /store/config`: store name and currency, active shipping methods (`price`, `estimatedDays`, `freeShippingThreshold`), payment methods (`{ id, name, code, provider, description, online }`) and `stripePublishableKey` (null when card payment is off). Methods with `online: true` are paid in the app (see [Card payments](#card-payments-stripe)); they are only listed while Stripe is configured.
- `GET /store/categories`: nested tree. `GET /store/categories/:idOrSlug`
- `GET /store/brands`, `GET /store/brands/:idOrSlug`
- `GET /store/products`: `search`, `categoryId` | `categorySlug` (includes subcategories), `brandId`, `minPrice`, `maxPrice`, `featured`, `inStock`, `sortField` (`newest` | `price` | `name`), `sortDirection`, `page`, `pageSize`
- `GET /store/products/:idOrSlug`: detail with variants, rating and related products
- `GET /store/products/:id/reviews`: approved reviews and rating distribution

`price` is the price actually charged (the discount price when there is one).
`onSale` tells whether a discount applies.

## Shopping (Bearer customer token)

- **Cart** is stored on the server, so it syncs across devices. (Not signed in? See [Guest checkout](#guest-checkout).)
  - `GET /store/cart?couponCode=&shippingMethodId=` returns `{ items, summary }`. The summary holds subtotal, discount, tax, shipping and total, computed by the same code checkout uses.
  - `POST /store/cart/items` `{ productId, variantId?, quantity }`. `variantId` is required when the product has variants.
  - `PATCH` and `DELETE /store/cart/items/:id`, `DELETE /store/cart`.
  - `POST /store/cart/merge` `{ items: [...] }` merges a guest cart kept on the device into the server cart after login.
- **Coupons:** `POST /store/coupons/validate` `{ code }`
- **Checkout:** `POST /store/checkout` `{ addressId | shippingAddress, billingAddress?, shippingMethodId, paymentMethodId, couponCode?, note? }`. It re-prices the cart, reserves stock, records the coupon use, creates a `pending` order and clears the cart. Validation problems return 400 with an `issues[]` list. The request's `Accept-Language` (`sq`, `en`, `de` or `sr`) is saved on the order and sets the language of its invoice and confirmation email; the order response already includes `invoice`. The response is the order plus `payment`: Stripe Payment Sheet parameters for online methods, otherwise `null` (see [Card payments](#card-payments-stripe)).
- **Orders:** `GET /store/orders`, `GET /store/orders/:id`, and `POST /store/orders/:id/cancel`. Cancelling is allowed while `canCancel` is true (pending, or processing and unpaid); a card-paid order is refunded to the card when cancelled (if Stripe refuses: `502 payment.refundFailed`, order unchanged). `POST /store/orders/:id/payment` returns `{ payment }` to pay or retry paying an unpaid online order.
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

**Languages.** Notifications are stored as a message key plus values, so each
reader sees them in their own language: `GET /store/notifications` and
`GET /notifications` translate them into the request's `Accept-Language`
(`sq`, `en`, `de` or `sr`). A push is written in the language the device sent
when it registered (`POST /store/devices`, `POST /staff/devices`), or the
store's default language for devices registered before that was saved.
Register the token again after the user changes the app language. Notifications
staff type in the web panel are shown exactly as typed.

## Staff mode (managers, workers, interns)

The same app has a separate staff mode, opened from Account → Staff mode. It
keeps its own session (stored apart from the shopper's), so a staff member can
be signed in as a customer at the same time. **Administrators are refused**:
they use the web admin panel only.

| Endpoint | Notes |
| --- | --- |
| `POST /staff/auth/login`, `/staff/auth/refresh`, `/staff/auth/logout`, `GET /staff/auth/me` | Staff accounts (`User`), same tokens as `/auth/*`. Login and refresh return 403 for the Administrator role. |
| `POST /staff/devices`, `DELETE /staff/devices/:token` | Expo push token for staff alerts (`StaffDevicePushToken`, separate from customer tokens). |
| `GET /staff/lookup?code=` | Scanned or typed code → `{ kind: 'order', order }` (by order number, needs `orders:view`) or `{ kind: 'product', product }` (by product or variant SKU, needs `products:view`). |
| `GET /orders?statuses=pending&statuses=processing` | Fulfilment queue. `refundRequested=true` lists open refund requests (manager approvals). |
| `PATCH /orders/:id/status`, `POST /orders/:id/cancel` | `orders:update` (workers, managers). |
| `POST /orders/:id/refund-request` `{ reason }` | `orders:update`. Staff without refund rights ask a manager. The order gets `refundRequest: { requestedAt, reason, requestedById }`. |
| `POST /orders/:id/refund` / `POST /orders/:id/refund-request/decline` | `orders:approve` (managers). A refund or cancel closes the request. |
| `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/mark-all-read` | Staff alerts, shared with the web panel. |

The staff screens are driven by `effectivePermissions` from login. What each role sees:

- **Worker:** the queue, start packing / shipped / delivered, cancel, request a refund, scan, alerts.
- **Manager:** everything a worker sees, plus the Approvals tab and direct refunds.
- **Intern:** read-only orders, products and stock, scan, alerts. Per-user overrides can grant more.

Staff alerts are stored as admin notifications and pushed to staff-app devices
of active staff holding the matching permission. Push `data` is
`{ scope: 'staff', module, targetId }`.

- **New order** (at checkout): sent to `orders:update`.
- **Low stock / out of stock** (at checkout, when a product first drops to its `lowStockThreshold` or below): sent to `inventory:update`.
- **Refund request:** sent to `orders:approve`.
- **Payment failed** (Stripe webhook, first failure of an order): sent to `orders:update`, e.g. "Order ORD-…: the card payment of 59.00 EUR failed. Your card was declined." Push `data` adds `paymentFailed: true`.

Product barcodes are expected to encode the SKU; order labels the order number.

## Card payments (Stripe)

Card, Apple Pay and Google Pay methods (`provider: "stripe"`, `online: true`
in `/store/config`) are paid in the app with the Stripe React Native
**Payment Sheet**. Cash on delivery and other offline methods work as before
(`payment: null`, staff mark them paid).

```env
STRIPE_SECRET_KEY=sk_...
STRIPE_PUBLISHABLE_KEY=pk_...
STRIPE_WEBHOOK_SECRET=whsec_...           # endpoint: POST /store/payments/stripe/webhook
STRIPE_UNPAID_ORDER_TIMEOUT_MINUTES=30    # 0 = never cancel unpaid orders
```

Without both keys, online methods are hidden from `/store/config` and an
online method sent to checkout is treated like an offline one.

**Flow**

1. `POST /store/checkout` (or `/store/checkout/guest`) with an online
   `paymentMethodId`. The order is created as `status: 'pending'`,
   `paymentStatus: 'pending'`, stock and coupon reserved, and the response adds:

   ```ts
   payment: {
     provider: 'stripe';
     paymentIntentId: string;
     clientSecret: string;      // PaymentIntent client secret (EUR, minor units)
     publishableKey: string;
     customerId?: string;       // signed-in customers: Stripe Customer, enables saved cards
     ephemeralKey?: string;     //   "
   } | null
   ```

   `payment` is `null` for offline methods, and also if Stripe was
   unreachable: the order exists, so retry with step 3.
2. ```ts
   await initPaymentSheet({
     merchantDisplayName: 'AG Market',
     paymentIntentClientSecret: payment.clientSecret,
     customerId: payment.customerId,
     customerEphemeralKeySecret: payment.ephemeralKey,
     applePay: { merchantCountryCode: 'XK' }, googlePay: { merchantCountryCode: 'XK' },
   });
   const { error } = await presentPaymentSheet();
   ```
   Then refetch the order. The server marks it paid only from Stripe's
   webhook, usually within seconds: show "processing" until `paymentStatus`
   is `paid` (a push `paymentReceived` also arrives for signed-in customers).
3. Pay again / retry: while the order has `canPay: true`, call
   `POST /store/orders/:id/payment` (Bearer) or
   `POST /store/guest-orders/:id/payment?token=` → `200 { payment }` (same
   shape). `409 payment.notPayable` when it is paid, cancelled or offline;
   `503 payment.unavailable` when Stripe is down.

**Order fields**: `paymentProvider: 'stripe' | null`, `paymentStatus`
(`pending` → `paid`, or `failed` after a declined attempt, which can still be
retried), `canPay: boolean`, `paymentDueAt: string | null`, `paidAt`. The
timeline gets "Payment received" / "Payment failed" entries.

**Unpaid orders**: an online order still unpaid at `paymentDueAt`
(30 minutes after checkout by default) is cancelled automatically: its
PaymentIntent is cancelled, stock and coupon are released and the customer is
notified (`orderCancelled`). A payment that still lands afterwards is
refunded automatically, as is a second payment of an already paid order.

**Cancellations and refunds**: customer/guest cancellation of a paid card
order, staff cancellation and staff refunds (`POST /orders/:id/refund`) refund
the card through Stripe first; if Stripe refuses, the order is left unchanged
(`502 payment.refundFailed`). Cancelling an unpaid order voids its
PaymentIntent.

**Invoices** are still issued at checkout. The PDF is built from the order
each time, so it shows the current payment status (Pending, Paid, Failed,
or the REFUNDED mark).

**Webhook (backend setup)**: in the Stripe dashboard add an endpoint
`https://<api>/store/payments/stripe/webhook` with events
`payment_intent.succeeded`, `payment_intent.payment_failed`, `refund.created`
and `charge.dispute.created`, `.updated`, `.closed`, and put its signing secret in `STRIPE_WEBHOOK_SECRET`. The endpoint has no auth: it checks
the `Stripe-Signature` over the raw body (400 if wrong), applies each event
once (redeliveries answer `{ received: true, duplicate: true }`) and is not
rate-limited. Locally: `stripe listen --forward-to localhost:4000/store/payments/stripe/webhook`.

## Guest checkout

Shoppers can buy without an account. Keep the cart on the device.

- **Quote** (no auth): `POST /store/cart/quote`
  `{ items: [{ productId, variantId?, quantity }], couponCode?, shippingMethodId? }`
  → `{ items, summary }`, the same shape as `GET /store/cart`, priced by the
  same code. Line `id` is `"<productId>:<variantId or empty>"`; repeated lines
  are merged; products that are gone or not sellable come back with
  `available: false` and an `unavailableReason` (they don't fail the quote).
  Max 100 lines; 60 requests per minute.
- **Checkout** (no auth): `POST /store/checkout/guest`

  ```ts
  {
    email: string; name: string; phone?: string;
    items: Array<{ productId: string; variantId?: string; quantity: number }>; // 1–100 lines
    shippingAddress: { name, line1, line2?, city, region?, postalCode?, country, phone? };
    billingAddress?: same;
    shippingMethodId: string; paymentMethodId: string;
    couponCode?: string; note?: string;
  }
  ```

  → `201` the order (same shape as signed-in orders, with `invoice`) plus
  `payment` (as above) and **`accessToken`**: a long random string that opens
  this one order. It is returned only here; store it on the device (e.g.
  `expo-secure-store`, keyed by order id). Errors are the same as signed-in
  checkout (400 `errors.checkoutFailed` with `issues[]`). 10 per minute per IP.
  The confirmation email with the invoice PDF goes to `email`, in the
  request's `Accept-Language`.
- **Guest order endpoints** (no Bearer; `token` = the accessToken; 30/min):
  - `GET /store/guest-orders/:id?token=` → the order
  - `POST /store/guest-orders/:id/invoice/link?token=` → `{ url, expiresAt }` (5-minute download link)
  - `POST /store/guest-orders/:id/cancel?token=` `{ reason? }` → the order; same rules as `canCancel`
  - `POST /store/guest-orders/:id/payment?token=` → `{ payment }`

  A wrong or missing token answers `404 order.notFound`, like a missing order.

**Storage**: guest orders have no customer (`customerId` null) and keep the
buyer in `guestEmail` / `guestName` / `guestPhone`; no `Customer` row is
created, so the email stays free to register. Only a hash of the access token
is stored. Guests get the email but no in-app notifications or pushes.

**Linking to an account**: guest orders with the same email are attached to
an account once that account has proven it owns the address: when the email
is verified, on password reset, and on every sign-in of a verified account.
(Attaching at plain registration would let anyone read a stranger's orders by
registering their email.) After that they appear in `GET /store/orders`; the
old access token keeps working.

## Error keys added

`auth.codeInvalid`, `auth.linkInvalid`, `auth.codeOrTokenRequired`,
`auth.resendTooSoon`, `auth.emailNotVerified`, `payment.unavailable`,
`payment.notPayable`, `payment.refundFailed`, `payment.webhookInvalid`.
New notification keys: `paymentReceived` (customer), `paymentFailed` (staff).
All in sq, en, de and sr.

## Shopping features added later

**Config.** `GET /store/config` adds `returnWindowDays`, `loyalty`
(`{ pointsPerUnit, pointValue, referralPoints }`, null when off) and
`socialLogin` (`{ google, apple }`: which buttons to show).

**Google and Apple sign-in.** `POST /store/auth/social`
`{ provider: 'google' | 'apple', idToken, nonce?, name?, marketingOptIn?, termsVersion?, referralCode? }` →
`{ customer, tokens, created }`. Send the raw `nonce`; the token may hold it
or its SHA-256. Apple gives the name only to the app and only the first time:
pass it as `name`. An existing account with the same address is joined; if that
address was never confirmed, its password and sessions are removed. Errors:
`auth.socialUnavailable`, `auth.socialInvalid`, `auth.socialEmailMissing`.

**Customer fields.** `hasPassword`, `marketingOptIn`, `loyaltyPoints`,
`termsVersion`. `POST /store/auth/register` also takes `marketingOptIn`,
`termsVersion`, `referralCode` (400 `referral.invalid`); `PATCH /store/auth/me`
takes `marketingOptIn`. `POST /store/auth/me/accept-terms` `{ version }`.
`GET /store/auth/me/export`: all stored data as JSON. `DELETE /store/auth/me`
takes `{ password }`, or `{ provider, idToken, nonce? }` when `hasPassword` is false.

**Finding products.** `GET /store/search/suggestions?q=` → `{ products, categories, brands }`;
`GET /store/filters?categoryId=` → `{ sizes, colors, minPrice, maxPrice }`;
product list filters `size`, `color`, `minRating`; `GET /store/products/:id/bought-together`.
Search ignores accents and tolerates typos. Names and descriptions follow `Accept-Language`.

**Cart and checkout.** `GET /store/cart`, `POST /store/cart/quote` and both
checkouts take `giftCardCode`; signed-in ones also `loyaltyPoints`. Send `country`
and `city` with cart and quote once the address is known: delivery prices and
tax can depend on them. The summary adds `giftCard`, `giftCardError`,
`loyaltyPointsUsed`, `loyaltyDiscount`, `loyaltyError` and `amountDue` (what is
left to pay; `total` is before the gift card). `POST /store/cart/shipping-options`
`{ items, country?, city? }` → `[{ id, name, description, estimatedDays, available, price }]`.
`POST /store/gift-cards/balance` `{ code }` → `{ last4, balance, expiresAt }` (404 `giftCard.invalid`).

**Orders.** New fields: `shipments[]` (`carrier`, `trackingNumber`, `trackingUrl`,
`status`, `items`), `refunds[]`, `refundedTotal`, `giftCardTotal`, `giftCardLast4`,
`loyaltyDiscount`, `amountDue`, `canRequestReturn`; `paymentStatus` can be
`partially_refunded`. `GET /store/orders/:id/refunds/:refundId/credit-note` is a PDF.
`POST /store/orders/:id/reorder` puts the products in the cart, like `/store/cart/merge`.

**Returns.** `GET /store/orders/:id/returns/eligibility` →
`{ canReturn, returnUntil, items: [{ orderItemId, name, returnableQuantity }] }`;
`POST /store/orders/:id/returns` `{ items: [{ orderItemId, quantity }], reason, comment?, photos? }`
with reason `damaged | wrong_item | not_as_described | changed_mind | other`;
`GET /store/returns`; `POST /store/returns/:id/cancel` while `canCancel`. Guests:
the same under `/store/guest-orders/:id/returns?token=`, without photos.
`POST /store/uploads/images` (multipart `file`, signed in) → `{ url }`, for returns, reviews and support.

**Alerts and history.** `GET|POST /store/alerts` `{ productId, variantId?, type: 'back_in_stock' | 'price_drop' }`
(409 `alert.notNeeded` when it is in stock), `DELETE /store/alerts/:id`.
`GET|POST /store/recently-viewed` `{ productId }`.

**Loyalty.** `GET /store/loyalty` → `{ enabled, points, pointValue, value, pointsPerUnit, referralCode, referralPoints, referrals, history }`.

**Reviews.** `POST /store/products/:id/reviews` takes `images` (up to 5 uploaded URLs); reviews show `images`, `reply`, `repliedAt`.

**Help.** `GET /store/faqs`, `GET /store/pages`, `GET /store/pages/:slug` (`body` is Markdown).
`GET|POST /store/support/tickets` `{ subject, message, orderId?, images? }`,
`GET /store/support/tickets/:id`, `POST …/:id/messages` `{ message, images? }`; a message reopens a closed ticket.

**Customer notifications** (`module` / `targetId`): `orders` / order, `returns` / return
(push data has `orderId`), `products` / product (back in stock, price drop), `cart`,
`support` / ticket, `reviews` / product.

**Staff mode.** `POST /staff/auth/login` takes `twoFactorCode` (401
`auth.twoFactorRequired` / `auth.twoFactorInvalid`). `/staff/lookup` also finds barcodes.
The order operations, returns, support and stock endpoints in
[integration.md](integration.md) work with the staff token and its permissions.
Staff alerts add new returns and disputes (`orders`) and support messages (`support` / ticket).

## Not included

- PayPal (`provider: "paypal"`) is not integrated and still behaves as an offline method.
- Fiscal receipts: they depend on the country's tax authority and provider.
