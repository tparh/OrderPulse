# P7 payments service — complete

## Delivered

- Implemented `NEW_IMPLEMENTATION/services/payments` covering:
  - Express 5 HTTP server on `:8081` with raw-body `POST /webhook` (HMAC-SHA256 `timingSafeEqual` verification, `x-razorpay-event-id` PostgreSQL deduplication, empty status-code bodies matching Go Gin `c.Status(...)`) and `POST /verify-payment` (live Razorpay lookup + D1-gated mock mode).
  - Decision D1 enforced via `ENABLE_PAYMENT_MOCK` (defaults to `false`; refuses to start when enabled with `NODE_ENV=production`).
  - `InmemPaymentProcessor` and `RazorpayPaymentProcessor` (`POST /v1/payment_links`, Basic auth, paise integer math via `BigInt`, fallback pricing matching Go `razorpay.go`).
  - `OrdersGateway` gRPC client over Consul (`consul:///orders`) calling `OrderService.UpdateOrder`.
  - Kafka consumer on `payments-service-group` for `order.created`, `order.cancelled`, `order.failed`, and `order.stock_failed` with `x-retry-count` / `dlq.main` handling and `order.failed` emission after retry exhaustion.
  - Consul registration under service name `payment` (singular, matching Go `payments/main.go:29`).
- Added `express@^5.1.0` and `@types/express@^5.0.0` and recorded them in `docs/migration/dependencies.md`.
- Updated `infra/compose.mixed.yml` to pass `RAZORPAY_ITEM_PRICES` to `payments-node`.

## Evidence

- `npm run build` — passed.
- `npm run lint` — passed.
- `npm test` — passed: 18 files, 34 tests.
- `npx vitest run --config vitest.integration.config.ts services/payments/test/payments.integration.test.ts` — passed (PostgreSQL Testcontainers `processed_events` schema & deduplication).
- Mixed stack: replaced `payments-go` with healthy `payments-node` on ports `2001`/`8081` alongside `stock-node`, `cart-node`, `orders-node`, `kitchen-go`, `notification-go`, and `gateway-go`.
- Consul health check: one passing `payment` instance (`payment-dd6f869a`).
- Golden-master parity (`REDIS_CONTAINER=infra-redis-1`):
  - Three consecutive pre-`SIGKILL` runs: 24/24 checks, 0 diffs each.
  - Forced `SIGKILL` + restart + Kafka rebalance + 4th run: 24/24 checks, 0 diffs.

## Notes

- First mixed-stack parity run caught an HTTP wire detail on `POST /webhook` (`$[14].payload`): Express's `res.sendStatus(200)` returns body `"OK"`, whereas Go Gin's `c.Status(http.StatusOK)` returns an empty body (`""`). Switched all `/webhook` status responses to `res.status(code).end()` and added a unit test assertion.
- No frontend source or frontend integration work was performed; that remains P8.

## Next step

Human review gate, then P7 `kitchen` (followed by `notification` and `gateway`).
