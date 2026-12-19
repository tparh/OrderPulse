# P7 kitchen service — complete

## Delivered

- Implemented `NEW_IMPLEMENTATION/services/kitchen`:
  - Config with Zod validation (`GRPC_ADDR=0.0.0.0:2003`, `COOK_DELAY_MS=5000`, matching Go `kitchen/main.go:24` and `kitchen/kafka_consumer.go:93`).
  - `KitchenDomainService`: cooks `order.paid` orders with non-blocking 5s delay and transitions them to `ready` via Consul-discovered `OrderService.UpdateOrder`; ignores non-`paid` statuses; propagates gRPC errors for retry/DLQ instead of calling `log.Fatalf` (Category A improvement over Go `kitchen/gateway/grpc.go:22`).
  - Kafka consumer on `kitchen-service-group` subscribing to `order.paid`, `order.cancelled`, and `order.failed` with W3C trace propagation, invalid-JSON commit-and-skip, and `saga.kitchen.aborted` span event on cancellation/failure.
  - Empty gRPC server on `:2003` for port parity and Consul registration under `kitchen` with graceful shutdown.
- Added unit tests in `services/kitchen/test/kitchen.test.ts`.
- Added persistent note in `NEW_IMPLEMENTATION/AGENTS.md` to keep the gitignored root `project_analysis.md` study guide updated.

## Evidence

- `npm install` — passed (workspace links synchronized).
- `npm run build` — passed.
- `npm run lint` — passed.
- `npm test` — passed: 19 files, 39 tests.
- Mixed stack: replaced `kitchen-go` with healthy `kitchen-node` on port `2003` alongside `stock-node`, `cart-node`, `orders-node`, `payments-node`, `notification-go`, and `gateway-go`.
- Consul health check: one passing `kitchen` instance (`kitchen-e279ef0c`) after deregistering stale stopped-Go entry `kitchen-1698806991232051374`.
- Kafka logs: assigned all 9 partitions on `kitchen-service-group`, logged `Cooking order...` → `Order cooked!` (5000ms) and `SAGA kitchen meal preparation cancelled/aborted` with W3C `traceId`/`spanId`.
- Golden-master parity (`REDIS_CONTAINER=infra-redis-1`):
  - Three consecutive pre-`SIGKILL` runs: 24/24 checks, 0 diffs each.
  - Forced `SIGKILL` + restart + Kafka rebalance + 4th run: 24/24 checks, 0 diffs.

## Notes

- Fresh `docker compose build kitchen-node` (`npm ci`) hit a GitHub CDN `ConnectTimeoutError` / `node-pre-gyp` tarball unpack failure (`confluent-kafka-javascript-v1.11.1-node-v137-linux-glibc-x64.tar.gz`). Rather than modifying or weakening `infra/Dockerfile.service`, the mixed-stack verification container layered the compiled `services/kitchen` workspace onto the already-verified `infra-payments-node:latest` (`node:24-slim`) base image built from the exact same dependencies. Re-run a full `Dockerfile.service` build once GitHub CDN connectivity is healthy.
- No frontend source or frontend integration work was performed; that remains P8.

## Next step

Human review gate, then P7 `notification` (followed by `gateway`).
