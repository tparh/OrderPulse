# P8 frontend integration — COMPLETE

## Summary

Completed end-to-end verification of the React 19 app in `NEW_IMPLEMENTATION/frontend/` against the running all-Node stack (`stock-node`, `cart-node`, `orders-node`, `payments-node`, `kitchen-node`, `notification-node`, `gateway-node`, all passing in Consul) via both the API suite (`34/34`) and interactive Chrome DevTools verification on `http://localhost:5173` (`9/9` steps, `111` network requests, `0` console errors, `0` warnings, `0` unexpected 4xx/5xx responses).

- **Zero React/TypeScript source edits:** `NEW_IMPLEMENTATION/frontend/src/` remains byte-identical to `ORIGINAL_PROJECT`.
- **One approved Nginx config fix (`B-FE-1`):** Updated `NEW_IMPLEMENTATION/frontend/nginx.conf` from `proxy_pass $upstream/api/;` to `proxy_pass $upstream;` (documented in `docs/migration/category-b-decisions.md`), fixing a pre-existing upstream bug (identical SHA-256 `124B92E51C49AD61C759C9E73E7DA45A187BE33CA22B49E17F052F5FCE759DF6`) where Nginx rewrote every `/api/*` request to literally `/api/`. Rebuilt and recreated `infra-frontend-1` via Docker Compose.

## Evidence

### 1. Docker Nginx Proxy Check (`http://localhost:5173`)
- `GET /` → `200`
- `GET /api/inventory` (no auth) → `401`
- `GET /api/auth/google/login` → `200` (Dev Sandbox HTML)
- `POST /api/users/login` (unknown user) → `404 {"error":"user not found"}`

### 2. API E2E Suite (`http://localhost:8080` / `http://localhost:8081`) — 34/34 passed
- OTP registration (`send-otp` → Redis `reg:otp:<email>` len 6 → `resend-otp` `429` cooldown → wrong OTP `400` → `verify-otp` `201`)
- Login (PascalCase payload/response) and `POST /api/users/refresh`
- Google Dev Sandbox consent HTML + customer & admin `307` callbacks
- Browse inventory, cart add/get/remove/clear (`F12`–`F16`)
- Order #47: async `PaymentLink`, webhook rejects bad sig (`400`), accepts valid HMAC-SHA256 (`200`, `notes.order_id`/`notes.customer_id`), replay dedupe (`200`), kitchen `paid → ready`, stock decremented `30 → 29`
- Order #48: `verify-payment` mock mode (`200`), customer cancel (`200`) → `cancelled → refunded`
- Admin RBAC (`403` for customer), orders list (`43`), analytics, inventory create/update, admin cancel order #49 (`refunded`), stock restored to `30`, temp item deleted

### 3. Live Chrome DevTools E2E (`http://localhost:5173`) — 9/9 passed
| Step | Area | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Register page (OTP UI) | PASS | `POST /api/users/register/send-otp [200]`; UI advanced to `Verify your email` with 6-digit OTP inputs & `Resend in 58s` |
| 2 | Google Dev Sandbox (Customer) | PASS | `307` → `/auth/callback` → `/`; toast `Welcome, Alex Mercer!`; header showed `alex.google@stratum.com`, `CUSTOMER` |
| 3 | Browse Inventory | PASS | `/products` loaded Cheese Burger (`₹199.00`, `19`), Potato Chips (`₹99.00`, `30`), Parmesan Truffle Fries (`₹149.00`, `15`) |
| 4 | Cart & Checkout | PASS | Added 1× Potato Chips (`POST /api/cart/items [200]`); created **Order #50** (`WAITING_PAYMENT`, async link `/success.html?orderID=50&customerID=...`); cart cleared |
| 5 | Order Detail & Payment Verify | PASS | Clicked `Verify Payment Status` → `POST .../verify-payment [200] {"status":"paid","verified":true}` → kitchen transitioned Order #50 to `READY` in +6s |
| 6 | Cancellation UI | PASS | Created **Order #51** (`WAITING_PAYMENT`); confirmed `Cancel Order` → `POST .../cancel [200]` → toast `Order cancelled. Saga compensation initiated.`, status `REFUNDED` |
| 7 | Orders List & Sign Out | PASS | `/orders` displayed `#51` (`REFUNDED`) and `#50` (`READY`); `Sign out` cleared session cleanly |
| 8 | Admin Console (Dev Sandbox) | PASS | Logged in as `admin@stratum.com` → `/admin` (`Operations Overview`), `/admin/orders` (`#51` down to `#1`), `/admin/inventory` (3 SKUs), `/admin/analytics` (`GET /api/admin/analytics [200]` returned `orderVolume: 46`, `statusBreakdown`) |
| 9 | Console & Network Audit | PASS | **0 console errors, 0 console warnings, 0 React errors, 0 unexpected 4xx/5xx** across all 111 requests |

## Pre-Existing Go / Frontend Parity Observations (not modified)
1. **Stale payment card on refunded orders (`OrderDetailPage.tsx:185`):** Checks `!isPaid && !isReady` (missing `!isCancelled`), so Order #51 (`REFUNDED`) still rendered `Awaiting Payment Confirmation` below the refunded banner.
2. **Unconditional stock increment on cancel (`stock/kafka_consumer.go` parity):** Cancelling `WAITING_PAYMENT` Order #51 incremented Potato Chips from `29` back to `30` (matching original Go behavior where `order.cancelled` restores item quantities regardless of prior status).
3. **Kitchen cancel-while-cooking race (Order #48):** Blocking 5s `cookOrder` sleep completed before reading queued `order.cancelled`, updating Order #48 to `ready` — matches Go `ORIGINAL_PROJECT/.../kitchen/kafka_consumer.go:57-67`.
4. **Hardcoded product metadata / analytics UI:** Item `#2` displays as `Hand-Cut Sea Salt Chips` in cart/orders (`site.ts`) vs `Potato Chips` in catalog/admin; `/admin/analytics` renders inventory valuation charts instead of `orderVolume`/`statusBreakdown`; toast briefly overlaps cart icon; `/admin/orders` also calls `GET /api/customers/admin%40stratum.com/orders`.

## Next step

Tag `p8-frontend-done`, push `node-migration`, and begin **P9 observability and hardening** (`F48` Consul heartbeat resilience, `F49` full Jaeger tracing including `cart`, `npm audit` findings, clean Docker builds once GitHub CDN recovers), followed by **P10 full-Node verification** (`F50`).
