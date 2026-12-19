# P7 gateway service — complete (all 7 backend services migrated)

## Delivered

- Implemented `NEW_IMPLEMENTATION/services/gateway`:
  - Zod-validated config with Decision **D1** enforced (`ENABLE_DEV_SANDBOX` defaults to `false`; refuses to start when `NODE_ENV=production`).
  - PostgreSQL `users` store (`PostgresGatewayStore`) matching `baseline/schema/gateway.sql` with cost-10 bcrypt hashing and OAuth user upsert.
  - Redis client (`IoRedisGatewayClient`) managing `reg:otp:<email>` (5m TTL), `reg:cooldown:<email>` (60s TTL), and `oauth:state:<hex>` (10m TTL).
  - Consul-discovered gRPC clients (`orders`, `stock`, `cart`) with `round_robin` load balancing and 5s deadlines.
  - Express 5 HTTP server on `:8080` implementing all 24 REST routes (`F01`–`F27`):
    - Global token-bucket rate limiter (5 req/s, burst 10 → `429 {"error":"Too many requests"}`).
    - Auth/RBAC middleware and gRPC→HTTP error mapping.
    - Direct register, OTP send/verify/resend, login (case-insensitive request, PascalCase `AuthResponse`), stateless refresh, Google OAuth2 + D1-gated Dev Sandbox.
    - Cart routes, inventory, customer orders (create/list/get/status/verify-payment/cancel), and admin routes (inventory create/update, orders list/cancel, analytics).
  - Exact Go `encoding/json` serializers (`Item.Price` as JSON number on HTTP, omitempty on empty `Items`/`PaymentLink`, lowercase `order`/`redirectToURL` on create-order response).
  - Calls `ensureTopics` for all 9 Kafka topics, publishes `user.otp_requested`, `user.registered`, and `order.cancelled`, registers in Consul last under `gateway`, and shuts down gracefully.
- Added unit tests (`services/gateway/test/gateway.test.ts`) and PostgreSQL Testcontainers integration test (`services/gateway/test/gateway.integration.test.ts`).

## Evidence

- `npm install` — passed (reused existing dependencies; 0 new downloads).
- `npm run build` — passed.
- `npm run lint` — passed.
- `npm test` — passed: 21 files, 50 tests.
- `npx vitest run --config vitest.integration.config.ts services/gateway/test/gateway.integration.test.ts` — passed (PostgreSQL Testcontainers `users` schema, bcrypt, OAuth upsert).
- **Full all-Node stack** (`stock-node`, `cart-node`, `orders-node`, `payments-node`, `kitchen-node`, `notification-node`, `gateway-node`):
  - Every single service healthy in Docker Compose.
  - Consul health sweep: `stock=1`, `cart=1`, `orders=1`, `payment=1`, `kitchen=1`, `notification=1`, `gateway=1` (after deregistering stale stopped-Go `gateway` entry `gateway-6326912672501559159`).
  - Golden-master parity (`REDIS_CONTAINER=infra-redis-1`):
    - Three consecutive pre-`SIGKILL` runs: **24/24 checks, 0 diffs each**.
    - Forced `SIGKILL` + restart + 4th run (after restocking seeded Cheese Burger `id='1'` from `0` back to `20` after ~20 real paid parity orders): **24/24 checks, 0 diffs**.

## Notes

- First all-Node parity run passed all 20 HTTP steps and caught a single proto field-casing mismatch on `CreateOrderRequest`: `oms.proto` defines lowercase `customerID` (not `CustomerID`). Fixed in `services/gateway/src/transport/grpcClients.ts` and `http.ts`.
- Like `kitchen-node` and `notification-node`, local verification layered compiled `services/gateway` onto the verified `infra-payments-node:latest` (`node:24-slim`) base image to avoid the GitHub CDN `node-pre-gyp` timeout; `infra/Dockerfile.service` was left unchanged.
- No frontend source or frontend integration work was performed; that begins in P8.

## Next step

P7 is complete! Human review gate, then **P8 frontend integration** (run unmodified React 19 app in `NEW_IMPLEMENTATION/frontend/` against the all-Node stack).
