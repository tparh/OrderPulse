# P8 frontend integration — in progress (API E2E 34/34 passed; UI blockers logged)

## Summary

Started P8 verification of the unmodified React 19 app in `NEW_IMPLEMENTATION/frontend/` against the running all-Node stack (`stock-node`, `cart-node`, `orders-node`, `payments-node`, `kitchen-node`, `notification-node`, `gateway-node`, all passing in Consul).

- **No files under `NEW_IMPLEMENTATION/frontend/` were modified** (preserves `AGENTS.md` / `PLAN.md` §15 requirement).
- **Full end-to-end API lifecycle matching every frontend call (`F01`–`F29`, `F30`–`F46`) passed 34/34** against `http://localhost:8080` and `http://localhost:8081`.
- **Two blockers prevent closing P8 / tagging `p8-frontend-done` yet:**
  1. **Pre-existing upstream bug in `frontend/nginx.conf` (affects `http://localhost:5173`):** Both `ORIGINAL_PROJECT/.../frontend/nginx.conf` and `NEW_IMPLEMENTATION/frontend/nginx.conf` (identical SHA-256 `124B92E51C49AD61C759C9E73E7DA45A187BE33CA22B49E17F052F5FCE759DF6`) contain:
     ```nginx
     set $upstream http://gateway:8080;
     proxy_pass $upstream/api/;
     ```
     In Nginx, combining a variable with a URI suffix rewrites **every** `/api/*` request to literally `/api/`, hitting Express auth middleware and returning `401 {"error":"Authorization header required"}` even on public routes (`/api/users/login`, `/api/auth/google/login`). The fix is removing `/api/` (`proxy_pass $upstream;`), which requires human approval before modifying `NEW_IMPLEMENTATION/frontend/nginx.conf`.
  2. **Interactive browser verification blocked:** Chrome DevTools remote debugging is not enabled on this machine (`Could not find DevToolsActivePort for chrome at ...\User Data\DevToolsActivePort (ENOENT)`). Enable at `chrome://inspect/#remote-debugging` to run interactive UI verification.

## Evidence

- **Consul health sweep (`http://localhost:8500/v1/health/state/any`):** all 7 services passing (`cart-59b7b2d7`, `gateway-0698b68c`, `kitchen-60804858`, `notification-5d4e6c2d`, `orders-a3fc9cc5`, `payment-4a557de9`, `stock-e4958417`).
- **API E2E suite (34/34 passed):**
  - OTP registration (`send-otp` → Redis `reg:otp:<email>` len 6 → `resend-otp` 429 cooldown → wrong OTP 400 → `verify-otp` 201 customer)
  - Login (PascalCase request/response) & token refresh (`POST /api/users/refresh`)
  - Google Dev Sandbox (`GET /api/auth/google/login?redirect=/products` consent HTML; customer & admin `GET /api/auth/google/callback?code=mock_code&...` → `307 http://localhost:5173/auth/callback?...`)
  - Inventory browse (`GET /api/inventory` — 3 seeded items)
  - Cart add / get / remove / clear (`F12`–`F15`)
  - Order #47: create → async `PaymentLink=/success.html?orderID=47&customerID=...` → webhook rejects bad signature (`400`) → accepts valid HMAC-SHA256 signature (`200`, notes keys `order_id`/`customer_id`) → replay event ID deduped (`200`) → kitchen transitions `paid` → `ready` → stock decremented `30 → 29`
  - Order #48: create → `verify-payment` mock mode (`200 {status:"paid",verified:true}`) → customer cancel (`200`) → `orders` reached `cancelled` → `refunded`
  - RBAC: customer blocked from `/api/admin/orders` (`403`)
  - Admin: list orders (`43`), analytics (`volume=43`), create inventory (`201`), update inventory (`200`), admin cancel order #49 (`200`, reached `refunded`), customer list orders (`3`), item `2` stock restored to `30` and temp item cleaned up
- **Vite dev proxy check (unmodified `NEW_IMPLEMENTATION/frontend/vite.config.ts` on `:5174`):**
  - `GET http://localhost:5174/` → `200 OK`
  - `POST http://localhost:5174/api/users/login` (unknown user) → `404 {"error":"user not found"}` (proves Vite proxy forwards `/api/*` intact to `:8080`, unlike Nginx `:5173`).
- **Nginx proxy bug proof (`http://localhost:5173`):**
  - `GET http://localhost:5173/` → `200 OK` (SPA shell loads)
  - `POST http://localhost:5173/api/users/login` → `401 {"error":"Authorization header required"}`
  - `GET http://localhost:5173/api/auth/google/login` → `401`
  - `GET http://localhost:5173/api/inventory` → `401`
- **Notification logs (`infra-notification-node-1`):** OTP email logged with `otpRedacted: true` / `body: "[REDACTED]"`, welcome emails dispatched for OTP and Google users, `order.created` events logged with `traceId`/`spanId`.
- **Jaeger (`http://localhost:16686/api/services`):** 6 backend services emitting (`gateway`, `payment`, `orders`, `stock`, `kitchen`, `notification`); observed 7-span cross-service traces spanning `gateway`, `orders`, `stock`, `payment`, and `kitchen`. (`cart` has `JAEGER_ADDR=jaeger:4318` configured; will be formally verified in P9.)

## Go/Node Parity Nuances Observed

1. **Kitchen cancel-while-cooking race (Order #48):** `order.paid` triggered the 5s blocking `cookOrder` sleep before the consumer loop read the queued `order.cancelled` message. `kitchen` therefore called `UpdateOrder(ready)` after `orders` had already transitioned to `cancelled` → `refunded`, leaving Order #48 in `ready`. Verified identical to Go `ORIGINAL_PROJECT/.../kitchen/kafka_consumer.go:57-67`.
2. **Stock compensation logging:** `services/stock/src/transport/kafka.ts:86-93` executes `service.incrementItems(items)` on `order.cancelled`/`order.failed` without emitting a success info log.
3. **Frontend `PaymentSuccessPage` route:** `payments-node` mock mode emits `/success.html?orderID=...&customerID=...`, which matches `<Route path="/success.html" element={<PaymentSuccessPage />} />` in `NEW_IMPLEMENTATION/frontend/src/App.tsx:66`.

## Remaining Inventory Rows (`F47`–`F50`)

- **F47** (`STRATUM React 19 Frontend`): `IN_PROGRESS` — API E2E 34/34 passed; blocked on `frontend/nginx.conf` approval and Chrome remote debugging.
- **F48** (`Consul Registration & Heartbeat`): `NOT_STARTED` (all 7 services observed passing in Consul; formal P9/P10 verification pending).
- **F49** (`OpenTelemetry Tracing`): `NOT_STARTED` (6 services and multi-service traces observed in Jaeger; formal P9 verification pending).
- **F50** (`Docker Compose Stack`): `NOT_STARTED` (formal clean-clone P10 verification pending).

## Next steps

1. **Human decision:** Approve fixing `NEW_IMPLEMENTATION/frontend/nginx.conf` (`proxy_pass $upstream/api/;` → `proxy_pass $upstream;`) as a Category B / upstream-bug fix so `http://localhost:5173` works via Docker Nginx, **or** keep `frontend/` byte-identical and verify via Vite dev server (`npm run dev`).
2. Enable Chrome remote debugging at `chrome://inspect/#remote-debugging` and re-run interactive browser verification for register, login, Google Dev Sandbox, browse, cart, checkout, payment verification, cancellation, and admin console.
3. Once F47 passes in the browser, tag `p8-frontend-done` and proceed to P9 (`F48`–`F49`) and P10 (`F50`).
