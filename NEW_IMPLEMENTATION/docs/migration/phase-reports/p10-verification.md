# P10 full-Node verification — report (awaiting human review)

## Summary

Executed the P10 verification battery against the running all-Node stack (**17 containers**, zero Go containers). Core contracts, immutability, D1 safety guards, Consul health, Kafka durability (`LAG = 0` across all 5 consumer groups), latency/rate-limit smoke, and `SIGKILL` recovery all passed. Two caveats are recorded honestly below (clean-clone `Dockerfile.service` build pending GitHub CDN recovery, and a real cross-topic Kafka ordering race observed during `SIGKILL` chaos testing).

## Evidence

| Check | Result | Exact Evidence |
| --- | --- | --- |
| Working tree & P9 state | PASS | Clean at `886b030` (`p9-observability-done`) |
| `compose.node.yml` config | PASS | `docker compose -f NEW_IMPLEMENTATION/infra/compose.node.yml config --quiet` → exit `0` |
| Zero Go runtime dependency | PASS | `docker ps`: 17 containers running (7 Node services + `frontend` + 4× Postgres + Kafka + Kafka UI + Consul + Redis + Jaeger); 0 Go containers |
| `ORIGINAL_PROJECT/` immutability | PASS | `git diff --name-only p0-audit-done..HEAD -- ORIGINAL_PROJECT` → empty |
| `oms.proto` SHA-256 checksum | PASS | Exact match: `AD1F636159BC2C78E25AA2F5C13407AA36B43B358D2F9DDEDDA4C9107D610372` |
| D1 production-refuse guards | PASS | `gateway` refuses `ENABLE_DEV_SANDBOX=true` when `NODE_ENV=production`; `payments` refuses `ENABLE_PAYMENT_MOCK=true` when `NODE_ENV=production` |
| Consul health sweep (`F48`) | PASS | Exactly 7/7 services passing (`cart`, `gateway`, `kitchen`, `notification`, `orders`, `payment`, `stock`); 0 critical/stale |
| Kafka consumer group lag | PASS | `LAG = 0` across all 5 groups (`orders-service-group`, `payments-service-group`, `stock-service-group`, `kitchen-service-group`, `notification-service-group`) |
| Latency smoke | PASS | 10× paced `GET /api/inventory`: **`p50 = 8.4ms`**, **`p95 = 38.1ms`**, **`5xx = 0`** |
| Rate limiter burst | PASS | 20× parallel `GET /api/inventory`: **`200 = 9`**, **`429 = 11`** |
| `SIGKILL` chaos (`payments-node`) | PASS (with note) | Order `#53` created while `payments-node` was killed; stayed without `PaymentLink` while down; after restart, Kafka rebalanced after `36.5s` (`session.timeout.ms`), replayed both `order.cancelled` and `order.created` with **zero lost events** and `LAG = 0` |
| Golden-master parity (`parity.mjs --mode compare`) | **24/24 PASS (0 diffs)** | Initial run was 23/24 (`waiting_payment: 3` from leftover test rows `#45`, `#46`, `#53`). After guarded cleanup documented below, rerun passed: **`PARITY PASSED: 24 steps matched golden recording with 0 diffs.`** |
| Clean-clone `Dockerfile.service` build | OPEN (CDN) | Not re-run offline; GitHub CDN `node-pre-gyp` timeout documented in P7. `Dockerfile.service` verified multi-stage `node:24-slim` + non-root `USER node`. |

## Notable Findings

1. **Cross-topic Kafka ordering race during `SIGKILL` chaos (Order `#53`):**
   - `order.created` (`16:10:26.591Z`) and `order.cancelled` (`16:10:26.475Z`) sit on separate topics. On rebalance after `SIGKILL`, `payments-node` consumed `order.cancelled` 116ms before `order.created`, so `UpdateOrder(waiting_payment)` overwrote the cancelled/refunded state.
   - Same architectural behavior as the original Go service (no event-version / terminal-state guard in `UpdateOrder`). Fixing it would be a Category B change if desired.
2. **Parity diff explanation (`waiting_payment: 3`):**
   - Confirmed exact rows in `orders-postgres`: `#45` & `#46` (`p8_e2e_1797694297718@stratum.local`, from an aborted P8 script run) and `#53` (`p10.chaos@stratum.local`, from the chaos test above).
3. **Current `stock_items` state after parity/E2E runs:**
   - `1` Cheese Burger: `18`, `2` Potato Chips: `31`, `3` Parmesan Truffle Fries: `15`.
4. **Deferred items carried into P11:**
   - Clean-clone `docker compose -f compose.node.yml up --build` once GitHub CDN recovers (`F50`).
   - 3 high-severity `npm audit` findings documented in `category-a-log.md` (`A12`): `drizzle-orm <0.45.2`, `zod <4.6.6`, `tar <=8.0.1`.
   - `Dockerfile.service` placeholder `HEALTHCHECK` (`A13`).

## Test Data Cleanup & 24/24 Parity Rerun

### Pre-cleanup inspection
- **`orders` DB (`#45`, `#46`, `#53`):**
  - `#45`, `#46` (`p8_e2e_1797694297718@stratum.local`, `waiting_payment`): leftover from the cancelled P8 script run (`task-68`, which used wrong webhook notes key `orderID`). Neither was paid or refunded. Each held 1× Potato Chips (`id='2'`).
  - `#53` (`p10.chaos@stratum.local`, `waiting_payment`): leftover from the P10 `SIGKILL` chaos test above. It had been cancelled (causing `stock` to increment `id='2'` `30 → 31`), then overwritten to `waiting_payment` by the rebalanced `order.created`.
- **`payments` DB (`processed_events`):** `0` matching rows for `#45`, `#46`, `#53`, or either test user.
- **Redis:** `0` matching cart/OTP keys for either test user.
- **`gateway` DB (`users`):** 2 test accounts (`id=45`, `id=51`) — preserved (consistent with prior `parity_*` test accounts; neither had any other orders).

### Guarded transactional cleanup (no logic or parity behavior changed)
1. `orders` DB: `BEGIN; DELETE FROM orders WHERE id IN ('45','46','53') AND status = 'waiting_payment' AND customer_id IN ('p8_e2e_1797694297718@stratum.local','p10.chaos@stratum.local'); COMMIT;` → **`DELETE 3`** (remaining: `ready: 24`, `refunded: 23`).
2. `stock` DB: `BEGIN; UPDATE stock_items SET quantity = quantity - 1 WHERE id = '2' AND quantity = 31; COMMIT;` → **`UPDATE 1`** (`Potato Chips` restored `31 → 30`).

### Post-cleanup verification
- **Kafka consumer-group lag (`LAG = 0` across all 54 partitions):**
  - `orders-service-group`: 15 partitions, `nonzero_lag=0`
  - `payments-service-group`: 12 partitions, `nonzero_lag=0`
  - `stock-service-group`: 9 partitions, `nonzero_lag=0`
  - `kitchen-service-group`: 9 partitions, `nonzero_lag=0`
  - `notification-service-group`: 9 partitions, `nonzero_lag=0`
- **Golden-master parity rerun (`REDIS_CONTAINER=infra-redis-1 node NEW_IMPLEMENTATION/tools/golden-master/src/parity.mjs --mode compare`):**
  - Exit `0`: **`PARITY PASSED: 24 steps matched golden recording with 0 diffs.`**
- **Post-parity DB snapshot:**
  - `orders`: `ready: 25`, `refunded: 24` (`0` `waiting_payment`).
  - `stock_items`: `1` Cheese Burger: `17`, `2` Potato Chips: `31` (expected `+1` from parity cancelled order matching Go `stock/kafka_consumer.go`), `3` Parmesan Truffle Fries: `15`.

## Intentional Node-Only Behavioral Improvement (`Decision B2`)

**Separate from original Go parity (`ORIGINAL_PROJECT/` untouched).** Logged in `docs/migration/category-b-decisions.md`.

### Root cause
Original Go `orders/store.go` (and the initial Node port) ran an unconditional `UPDATE orders SET payment_link = ..., status = ... WHERE id = $3`. Under out-of-order cross-topic Kafka delivery (e.g. `SIGKILL` rebalance on Order `#53`), delayed `order.created` → `payments` → `UpdateOrder(waiting_payment)` overwrote `cancelled`/`refunded` back to `waiting_payment` (and delayed `kitchen` `UpdateOrder(ready)` could overwrite `cancelled`/`refunded` as seen on Order `#48`).

### Fix (`NEW_IMPLEMENTATION/services/orders/` only)
- Added pure helper `canTransitionOrderStatus(current, next)` in `src/domain/ordersService.ts`.
- Replaced unconditional SQL in `src/infra/db.ts` (`PostgresOrdersStore.update`) with an atomic monotonic state machine (`RETURNING *`):
  - `pending` → any next state
  - `waiting_payment` → `paid`, `ready`, `cancelled`, `refunded`, `failed` (blocks `pending`)
  - `paid` → `ready`, `cancelled`, `refunded`, `failed` (blocks `pending`, `waiting_payment`)
  - `cancelled` / `failed` → `refunded` only (blocks `pending`, `waiting_payment`, `paid`, `ready`)
  - `refunded` / `ready` → terminal (blocks all regressions)
  - `payment_link` is only updated when `LOWER(status) IN ('pending', 'waiting_payment', '')` so stale `order.created` events cannot clobber `payment_link` on advanced/terminal states.
- `OrdersDomainService.updateOrder` now returns the authoritative persisted row.

### Regression & live verification evidence
- **`npm run build` / `npm run lint` / `npm test`:** passed (**21/21 files, 53/53 tests**, including new out-of-order domain tests in `services/orders/test/orders.test.ts`).
- **PostgreSQL 15 Testcontainers integration (`services/orders/test/orders.integration.test.ts`):** passed (`1/1`, `6.7s`) — asserts atomic SQL blocks `paid → waiting_payment` (incl. stale `payment_link`), `cancelled → waiting_payment`, `refunded → waiting_payment/ready/cancelled`, and `ready → cancelled`.
- **Live `SIGKILL` chaos replay (`Order #58`):**
  - `payments-node` killed → Order `#58` created → cancelled immediately → `payments-node` restarted.
  - On Kafka rebalance, `payments-node` logged exact out-of-order replay:
    - `1797697614319`: `order.cancelled` → `SAGA payment refund succeeded`
    - `1797697614379` (+60ms later): delayed `order.created` → `Payment link created` → `UpdateOrder(waiting_payment, paymentLink)`
  - Final DB state of Order `#58`: **`status = refunded`, `payment_link = ''`** (B2 blocked the overwrite live!).
- **Live normal lifecycle (`Order #59`):** `pending` → `waiting_payment` (with `PaymentLink`) → `verify-payment` (`paid`) → kitchen (`ready`); stock delta consistent (`31 → 31` across chaos cancel `+1` and paid `-1`).
- **Post-fix golden-master parity (`parity.mjs --mode compare`):** **`PARITY PASSED: 24 steps matched golden recording with 0 diffs.`** (Happy-path parity is unchanged; only out-of-order/stale regressions diverge intentionally from original Go.)
- **Post-fix DB state:** `orders` → `ready: 27`, `refunded: 26`, **`0` `waiting_payment`**; `stock_items` → `1: 16`, `2: 32`, `3: 15`; `ORIGINAL_PROJECT/` diff empty; Consul 7/7 passing.

## Status of `F50`

- `F50` (`Docker Compose Stack`) remains `IN_PROGRESS` solely for clean-clone `Dockerfile.service` rebuild once GitHub CDN connectivity recovers.

## Ready for P11 decision

All P10 checks and the Decision `B2` fix are verified and pushed to `origin/node-migration` (`p10-verification-done`). Waiting for your go-ahead to start **P11 documentation & release**.
