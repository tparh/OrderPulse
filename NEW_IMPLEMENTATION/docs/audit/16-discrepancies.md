# S16: Discrepancies & Resolution of Unknowns (U1–U18)

## 1. README Claims [C] & [R] vs Verified Code
| Claim / Item | README Statement | Verified Go Code Reality | Status |
| --- | --- | --- | --- |
| Go version | Go 1.20+ | `go 1.26.0` in `go.work:1` and all `go.mod` files | **FALSE** |
| Postgres ORM | GORM + `AutoMigrate` | Raw `database/sql` + `github.com/lib/pq` (`CREATE TABLE IF NOT EXISTS` in `*/store.go`) | **FALSE** |
| Database tables | `users`, `orders` + `order_items`, `payments`, `items` | `users`, `orders` (with `items JSONB`), `processed_events` (no `payments` table), `stock_items` | **FALSE** |
| Stock locking | Row-level locking (`SELECT ... FOR UPDATE`) | `LevelReadCommitted` tx with `UPDATE ... WHERE id = $2 AND quantity >= $1` (`stock/store.go:165-186`) | **FALSE** (optimistic/atomic SQL update, not `FOR UPDATE`) |
| Kitchen port | `2004` (2003 unused) | `localhost:2003` (`kitchen/main.go:24`) | **FALSE** |
| Redis cart key | `cart:<customer_id>` | `<customerID>` directly (`cart/store.go:74, 100`) | **FALSE** |
| Notification topics | `order.paid`, `user.otp_requested`, `user.registered` | `order.created`, `user.otp_requested`, `user.registered` (`notification/kafka_consumer.go:30-34`) | **FALSE** |
| Consul TTL & LB | 1s TTL, round-robin resolver | 5s TTL (`consul.go:48`) with 1s heartbeat; one-shot `rand.Intn` selection (`grpc.go:27`) | **FALSE** |
| REST route count | 19 routes | 24 routes in `gateway` + 2 routes in `payments` | **FALSE** |
| Customer ID auth | Unverified inference | `gateway/http_handler.go:908, 930, 953, 976, 1039, 1225` **DO** verify `customerID == token.customerID` (or `admin`) | **CONFIRMED** |
| `OrderService.UpdateOrder` | Undocumented caller | Called by `payments` (`payments/service.go:27`) AND `kitchen` (`kitchen/kafka_consumer.go:64`) | **CONFIRMED** |
| Distributed Sagas & DLQ | "Sagas and DLQ" | Hand-rolled choreography via `order.created`, `order.paid`, `order.cancelled`, `order.failed`, `order.stock_failed`, `order.refunded`, plus `dlq.main` after 3 retries (`common/broker/kafka.go:15-19, 136-174`) | **CONFIRMED** |
| Dev Sandbox & In-Mem | Dev Sandbox Google login & in-memory payment | Both exist in `gateway/http_handler.go:576, 712` and `payments/main.go:82`, `payments/http_handler.go:75` | **CONFIRMED** |

## 2. Resolution of U1–U18
- **U1 (Kafka payload/keys/headers):** JSON payloads (`pb.Order`, `UserOTPRequestedPayload`, `UserRegisteredPayload`); keys `order.ID` or `email`; W3C `traceparent` + `x-retry-count`. (`05-kafka.md`)
- **U2 (`ReaderConfig`):** `StartOffset: FirstOffset` (earliest), `FetchMessage` + explicit `CommitMessages`. (`05-kafka.md`)
- **U3 (`WriterConfig`):** `LeastBytes` balancer, `RequireOne` acks, `BatchTimeout: 10ms`, `EnsureTopics` creates 3 partitions / RF=1. (`05-kafka.md`)
- **U4 (Topics/DLQ):** 9 topics including `dlq.main`. (`05-kafka.md`)
- **U5 (Full proto):** `oms.proto` audited (`04-grpc.md`).
- **U6 (Consul):** 5s TTL, 1s heartbeat, `CheckDeregister`, `rand.Intn` discovery (`11-discovery-observability.md`).
- **U7 (DB models):** Raw SQL tables, `price BIGINT` in paise (`06-database.md`).
- **U8 (Stock locking):** Atomic `UPDATE ... WHERE quantity >= $1` in `ReadCommitted` tx (`06-database.md`).
- **U9 (JWT):** HS256, `customer_id`/`role`/`token_type`, 10m access / 10d refresh, stateless (`08-auth.md`).
- **U10 (OTP):** 6-digit in Redis `reg:otp:<email>` (5m TTL, max 3 attempts), 60s cooldown, plaintext OTP in Kafka (`08-auth.md`).
- **U11 (Google OAuth):** `oauth:state:<hex>` in Redis (10m TTL); `mock_*` bypass when `GOOGLE_CLIENT_ID == ""` (`08-auth.md`).
- **U12 (Payments):** `/webhook` (raw body HMAC-SHA256, `processed_events` dedupe) + `/verify-payment` (`09-payments.md`).
- **U13 (Cancel/Saga):** Gateway publishes `order.cancelled`; `orders` marks cancelled, `stock` increments items, `payments` emits `order.refunded`, `kitchen` logs abort (`05-kafka.md`).
- **U14 (Rate limit):** Global `rate.NewLimiter(5, 10)` (`03-http-api.md`).
- **U15 (Docker):** Single root `Dockerfile` with `ARG SERVICE`; `docker-compose.dev.yml` has full stack (`12-infra.md`).
- **U16 (Go tests):** Only `payments/service_test.go` (`14-tests.md`).
- **U17 (Error JSON & gRPC mapping):** `{"error": "..."}`; `InvalidArgument`/`FailedPrecondition`→400, `NotFound`→404, `Unauthenticated`→401, else 500 (`03-http-api.md`).
- **U18 (Frontend):** `localStorage` tokens, auto-refresh on 401, `VITE_API_BASE_URL` (`13-frontend.md`).
