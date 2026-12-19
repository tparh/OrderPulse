# P9 observability & hardening — COMPLETE

## Delivered

- **Closed the real Jaeger tracing gap (`F49`):**
  - During P9 audit, Jaeger traces under `gateway` had `otel.scope.name = go.opentelemetry.io/contrib/instrumentation/google.golang.org/grpc/otelgrpc` (left over from the stopped Go gateway), and `cart` had zero spans because `@stratum/telemetry` initializes `NodeSDK` without auto-instrumentations.
  - Added zero-new-dependency W3C `traceparent` propagation:
    - `services/gateway/src/transport/http.ts`: Express middleware wraps every HTTP request in a `gateway` active span (`http.method`, `http.target`, `http.status_code`).
    - `services/gateway/src/transport/grpcClients.ts`: injects W3C `traceparent` into `grpc.Metadata` on every outbound RPC (`orders`, `stock`, `cart`).
    - `services/orders/src/transport/stockClient.ts`: injects W3C `traceparent` into outbound `StockService.CheckIfItemIsInStock` metadata.
    - `services/cart/src/transport.ts`, `services/orders/src/transport/grpc.ts`, `services/stock/src/transport/grpc.ts`: extract W3C `traceparent` from `call.metadata` and run handlers inside `startActiveSpan`.
- **Hardened Consul discovery tests (`F48`):**
  - Added unit tests in `packages/discovery/test/discovery.test.ts` covering `discoverService`, `registerService` (`5s` TTL, `10s` critical deregister, `1s` heartbeat), `onHeartbeatError`, and `deregister`.
- **Packaging & security hygiene:**
  - Fixed duplicate `"dependencies"` key in `services/cart/package.json`.
  - Created `docs/migration/category-a-log.md` recording all Category A improvements (`A1`–`A13`), including deferred `npm audit` items.
  - Deployed updated compiled `dist/` bundles to `gateway-node`, `orders-node`, `stock-node`, and `cart-node` and restarted them.

## Evidence

- **`npm run build` / `npm run lint` / `npm test`:**
  - Build: passed across all 9 packages + 7 services.
  - Lint (`eslint .`): passed (0 errors).
  - Unit tests: **21/21 files, 52/52 tests passed** (includes new `@stratum/discovery` tests).
- **Live Jaeger distributed tracing (`http://localhost:16686`):**
  - All **7/7** Node services visible: `gateway`, `stock`, `kitchen`, `cart`, `payment`, `orders`, `notification`.
  - Verified connected multi-service W3C `traceparent` traces:
    - `b67b1988e80739ad77a0861e7c79e20d` (2 spans): `gateway:GET /api/auth/google/callback` → `notification:Kafka - consume - user.registered`
    - `72ffbeeae2b8a399c29a1b1233ff2612` (2 spans): `gateway:POST /api/cart/items` → `cart:api.CartService/AddItem`
    - `0c1110b884b148f9337df3d889303465` (2 spans): `gateway:GET /api/cart` → `cart:api.CartService/GetCart`
    - `f14d292be924dc763aa4d6405a041a1b` (2 spans): `gateway:DELETE /api/cart` → `cart:api.CartService/ClearCart`
    - `766412953e17494a1a7805d2f04b4560` (5 spans, **5 services**): `gateway:POST .../orders` → `orders:api.OrderService/CreateOrder` → `stock:api.StockService/CheckIfItemIsInStock` → `payment:Kafka - consume - order.created` + `notification:Kafka - consume - order.created`
    - `c31f3fce5c5eb1b07829efc244ac1b50` (7 spans, **5 services**): `gateway:POST .../orders/52/cancel` → `orders:api.OrderService/GetOrder` → `orders`/`stock`/`kitchen`/`payment` `Kafka - consume - order.cancelled` → `orders:Kafka - consume - order.refunded`
- **Consul (`F48`):** all 7 Node services passing (`cart`, `gateway`, `kitchen`, `notification`, `orders`, `payment`, `stock`); confirmed old stopped `gateway-5c76a1cf` auto-reaped via `DeregisterCriticalServiceAfter: 10s`.
- **Log secret scan:** scanned all 7 live Node container logs for JWTs (`eyJ...`), placeholder secrets, `passwordHash`, and plaintext OTP bodies → **0 hits**.
- **`npm audit --audit-level=high`:** 3 high-severity findings logged in `category-a-log.md` (`A12`): `drizzle-orm <0.45.2` (breaking), `zod <4.6.6` (major breaking 3→4), `tar <=8.0.1` (transitive build-time).

## Next step

Tag `p9-observability-done`, push `node-migration`, and begin **P10 full-Node verification** (`F50`: clean-clone all-Node Docker Compose startup, chaos/restart resilience, load smoke, and final pre-release checks), followed by **P11 documentation & release**.
