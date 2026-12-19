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
| Golden-master parity (`parity.mjs --mode compare`) | 23/24 (1 data diff) | Single diff: `$[19].payload.statusBreakdown.waiting_payment` expected `<MISSING>`, actual `3` — caused by leftover test orders `#45`, `#46` (from aborted P8 run), and `#53` (from P10 chaos race) |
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

## Status of `F50`

- `F50` (`Docker Compose Stack`) set to `IN_PROGRESS` pending clean-clone `Dockerfile.service` rebuild once GitHub CDN connectivity recovers.

## Waiting for human direction

- No tag created yet and no push performed. Ready for your call on:
  1. Cleaning leftover test orders (`#45`, `#46`, `#53`) / resetting seeded stock (`1:20, 2:30, 3:15`) if you want a pristine `24/24` parity re-run.
  2. Whether to add a Category B terminal-state guard against the cross-topic `waiting_payment` overwrite race.
  3. Pushing `p9-observability-done` + P10 report commit, and moving to **P11 documentation & release**.
