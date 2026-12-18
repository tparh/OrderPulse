# STRATUM Go → Node.js/TypeScript Migration: Architect’s Plan and Antigravity Execution Pack

*Prepared 18 Dec 2026 for the repository `jaydeepjr28/Order-Management-service---go-Microservices`. Part 1 of 5: evidence, summary, disagreements, architecture mapping, technology mapping.*

## 0. Read this first: what I actually verified

You asked me not to invent repository findings, so here is the exact boundary of my knowledge.

**What I did:** I opened the public GitHub page of the repository (branch `main`, 10 commits) and read its full README, including the folder structure, the environment-variable template, the database table, the REST endpoint list, the Mermaid architecture diagram and an excerpt of the gRPC contract. I also checked current facts about Node.js LTS lines and the maintenance state of Kafka client libraries.

**What I could not do:** read any source file. I have not seen the full `.proto`, the GORM models, the Kafka payload structs, the consumer/producer configuration, the Dockerfile, the compose files, the Go tests or the frontend code. GitHub blocks automated access to those files.

Every statement below therefore carries one of these tags:

| Tag | Meaning |
| --- | --- |
| **\[R\]** | Stated in the README. Reliable as documentation, but not yet proven against code. |
| **\[C\]** | A README *claim* about behaviour (for example “Sagas and DLQ”). Must be proven in code before anyone relies on it. |
| **\[I\]** | My inference from the README. Plausible, unverified. |
| **\[V\]** | Unknown. Antigravity must discover it in Phase 0. |

The consequence is deliberate: the plan below does not assume the unknowns. Phase 0 and Phase 1 are designed to turn every **\[C\]**, **\[I\]** and **\[V\]** into a verified fact, and later phases consume those facts instead of my guesses.

## 1. Executive summary

**What the system is \[R\].** “STRATUM” is a Go 1.20+ multi-module workspace (`go.work`) with seven backend services (gateway, orders, payments, stock, kitchen, cart, notification), a shared `common` library (proto stubs, JWT helpers, Kafka broker wrapper, Consul discovery), and a React 19 + TypeScript + Vite frontend. Infrastructure is Kafka in KRaft mode, Consul, Redis 7, four PostgreSQL 15 instances, Jaeger and Kafka UI.

**Is the migration feasible?** Yes, and the shape of your requirement makes it safer than most rewrites. Because you want identical wire contracts (same `.proto`, same Kafka topics, same HTTP routes, same database schemas), you can use a **strangler migration**: replace one Go service at a time with its Node.js twin, run Go and Node services side by side in one Docker Compose network, and prove equivalence against the *real* Go counterparts. You never have to guess whether a Node service behaves like the original; the original is sitting next to it.

**The five things most likely to hurt a MERN developer on this project:**

1. **Consul-driven client-side gRPC load balancing.** The Go code registers with 1-second TTL heartbeats and round-robins across instances **\[R\]**. `@grpc/grpc-js` can do this only through its custom-resolver extension point, which is thinly documented. This needs a time-boxed spike.
2. **Kafka behavioural differences.** Producer partitioner hashing, offset-commit timing, rebalancing and retry semantics differ between `segmentio/kafka-go` and any Node client. Mixed Go/Node operation can silently break per-key ordering if the partitioners disagree.
3. **GORM `AutoMigrate` and row-level locking.** The Go services create their own schemas **\[R\]**, and stock uses row-level locks **\[R\]**. Prisma has no native `SELECT … FOR UPDATE`; and an ORM-generated schema will not match a GORM-generated one unless you introspect rather than redesign.
4. **Razorpay webhook signature verification** is computed over the *raw* request body. Express’s JSON parser destroys it unless the webhook route is mounted differently.
5. **Data and token compatibility.** Existing bcrypt hashes, HS256 JWT claims, refresh-token storage, OTP storage and money column types must remain readable by the Node services, or users and in-flight orders break at cutover.

**Three discoveries you must decide on (Section 2):** the README publishes what look like real credentials; the original has a “Developer Sandbox” login and an “in-memory mock” payment mode that conflict with your “no mocks in the final result” rule; and KafkaJS may not be the best Kafka client choice.

**On “one serious attempt”:** I recommend you do not run this as a single monolithic prompt. A long agentic run loses context and compounds early mistakes. Instead use a short permanent *constitution* file, per-phase prompts, a persistent `MIGRATION_STATE.md`, and a Git checkpoint after every phase. Done this way, you effectively have many attempts, and a bad phase costs one `git reset`, not the project.

## 2. Where I challenge or refine your brief

**2.1 Secrets are exposed in the README.** The README’s `.env` example contains values that look like a real Razorpay test key ID and secret, a Razorpay webhook secret, and a weak JWT signing secret. Treat them as compromised: rotate them in the Razorpay dashboard now, and instruct Antigravity never to copy values from the README or from any committed `.env`. Provide only `.env.example` with placeholders. Also check whether the `.env` file itself is committed; the README says services read a root `.env`.

**2.2 “No mocks in the final result” collides with the original design.** The README lists “In-memory mock” under payments **\[R\]** and a “Developer Sandbox” Google login that activates when `GOOGLE_CLIENT_ID` is empty **\[R\]**. Combined with “automatic role assignment for administrators (`admin@stratum.com`)” **\[R\]**, a sandbox login could let anyone become admin if it is ever enabled in production **\[I\]**. Decision **D1** below.

**2.3 KafkaJS is not automatically the right choice.** `@confluentinc/kafka-javascript` is actively released (the 1.x line, with a KafkaJS-compatible promisified API, librdkafka underneath, and OpenTelemetry/APM vendor support). KafkaJS has historically had a slow release cadence, and Antigravity must check its latest publish date before adopting it. The librdkafka-based client also uses a Java-compatible default partitioner, which matters for compatibility. Trade-off: it is a native addon, so Docker base images must be glibc-based (Debian slim), not Alpine. Decision **D2**.

**2.4 Prisma needs a plan for locking.** Prisma is the friendliest ORM for a MERN developer, but stock’s row-level locking needs `$queryRaw` with `SELECT … FOR UPDATE` inside an interactive transaction. That is workable. Drizzle or Kysely express locking natively. Decision **D3**, resolved by a spike (S3).

**2.5 Pin the Node version after checking, not from memory.** nodejs.org currently shows Node 24 “Krypton” as an LTS line and Node 26 as the newer line, with the snippets I retrieved disagreeing on whether 26 has already entered LTS. Antigravity must read nodejs.org at start, then choose the Active LTS line whose native-addon dependencies (gRPC, Kafka client, bcrypt) ship prebuilt binaries. Node 24 is the conservative default.

**2.6 Express.** Express 5 is the current major. Use it, with `helmet`, `cors`, a rate limiter, and Zod validation. I am not pushing Fastify; you asked for Express, and the gateway’s needs are modest.

**2.7 The frontend is your best test oracle.** It is already TypeScript on React 19 **\[R\]**. Run it *unmodified* against the Node gateway. If it needs even one change, you have broken an API contract, and that must be documented as a Category B change.

**2.8 Scripts.** The repo’s lifecycle scripts are PowerShell **\[R\]**. Port them to cross-platform Node scripts or `npm run` tasks; this is a safe improvement.

### Decisions I need from you (defaults I will build the plan around)

| ID | Decision | My default |
| --- | --- | --- |
| **D1** | Keep Dev Sandbox login and payment mock mode? | Preserve **only if the Go code really has them**, behind an explicit flag that defaults to off and makes the service **refuse to start** when enabled with `NODE_ENV=production`. Documented as a Category B security change. |
| **D2** | Kafka client | Spike S2 decides; default `@confluentinc/kafka-javascript`, fallback KafkaJS. |
| **D3** | Database layer | Prisma with raw SQL for locks; fallback Drizzle. Spike S3 decides. |
| **D4** | Migration style | Strangler (mixed Go/Node), not clean-room. |
| **D5** | Where the work lives | Your own fork or new repo (not your friend’s), branch `node-migration`, new top-level `node/` directory, Go code untouched. |

## 3. The original architecture as documented

### 3.1 Services \[R unless noted\]

| Service | Port | Storage | Sync (gRPC) | Async (Kafka) | Notes |
| --- | --- | --- | --- | --- | --- |
| **gateway** | 8080 | PostgreSQL `gateway` (:5435): `users` | Client of cart, orders, stock | Produces `user.otp_requested`, `user.registered` | Gin REST edge; JWT, Google OAuth, RBAC, rate limiting (folder comment) |
| **orders** | 2000 | PostgreSQL `orders` (:5433): `orders`, `order_items` | Server: `OrderService`; client: `StockService.CheckIfItemIsInStock` | Produces `order.created`; consumes `order.paid` | Status starts `pending` |
| **payments** | 2001 | PostgreSQL `payments` (:5434): `payments` | none documented | Consumes `order.created`; produces `order.paid` | Razorpay SDK, webhooks, “in-memory mock”; stores payment link |
| **stock** | 2002 | PostgreSQL `stock` (:5436): `items` | Server: `StockService` | Consumes `order.paid` | Row-level locking |
| **kitchen** | 2004 | none documented | none documented | Consumes `order.paid` | “Order dispatch” |
| **cart** | 2005 | Redis DB 0, key `cart:<customer_id>`, TTL | Server: `CartService` | none | Server-owned basket |
| **notification** | 2006 | none documented | none documented | Consumes `order.paid`, `user.otp_requested`, `user.registered` | Gmail SMTP, OTP and welcome mail, falls back to terminal logging |
| **frontend** | 5173 | n/a | n/a | n/a | React 19, TS 5.9, Vite 8, Tailwind, TanStack Query v5, Zustand, React Hook Form, Zod |

Infrastructure: Kafka (KRaft) and Kafka UI (:8085), Consul (:8500), Jaeger UI (:16686, OTLP HTTP :4318), Redis 7, four Postgres 15 instances. Port 2003 is unused in the README; check why **\[V\]**.

### 3.2 Contracts documented in the README

**gRPC (package `api`, file `common/api/oms.proto`):** `OrderService` {CreateOrder, GetOrder, UpdateOrder}; `StockService` {CheckIfItemIsInStock, GetItems, CreateItem, UpdateItem}; `CartService` {GetCart, AddItem, RemoveItem, ClearCart}. Message definitions are *not* shown; the full file is a **\[V\]**. Because the package is `api`, wire method paths look like `/api.OrderService/CreateOrder`. The Node implementation must keep `package api;` or Go and Node services will not interoperate.

**Kafka topics (names in README diagram):** `order.created`, `order.paid`, `user.otp_requested`, `user.registered`. The README also describes order cancellation as a “Saga rollback” and stock “depletion”, which implies more topics or events than the four shown **\[I\]**. Payload encoding, keys, headers, consumer-group IDs and partition counts are all **\[V\]**.

**REST (19 routes at `:8080`):** register send-otp, register verify-otp, login, refresh, Google login, Google callback; cart get/add/remove-item/clear; customer orders create/list/get/cancel; admin orders list/cancel, admin inventory create/update, admin analytics. Request/response shapes, status codes, error format and CORS behaviour are **\[V\]**.

**Environment variables (names only):** per-service `*_POSTGRES_PASSWORD` (prod and `DEV_` variants), `JWT_SECRET_KEY`, `RAZORPAY_KEY_ID/_SECRET/_WEBHOOK_SECRET`, `KAFKA_BROKERS`, `CONSUL_ADDR`, `REDIS_ADDR`, `JAEGER_ADDR`, `GATEWAY_HTTP_ADDRESS`, `FRONTEND_URL`, `GOOGLE_CLIENT_ID/_SECRET/_REDIRECT_URL`, `ADMIN_EMAIL`, `SMTP_HOST/_PORT/_EMAIL/_PASSWORD/_SENDER_NAME`. Per-service ports, DB URLs and tuning variables are probably elsewhere **\[V\]**.

### 3.3 Inferences worth testing early

- `OrderService.UpdateOrder(Order)` exists but the diagram shows no caller. The README says the frontend polls for the payment link, which implies **payments → orders via `UpdateOrder`** sets `payment_link` (and maybe status) **\[I\]**. If true, payments is also a gRPC client, and an undocumented synchronous edge exists.
- `CheckIfItemIsInStock` is a *check*, not a reservation, although the README says “reservation” **\[R\]**. Overselling between check and `order.paid` is therefore possible **\[I\]**. This is existing behaviour to reproduce, and any fix is Category B.
- “Distributed Sagas & Dead-Letter Queues” **\[C\]**: the README’s own roadmap suggests moving Saga rollbacks to Temporal later, which hints the current saga is hand-rolled. The existence of a DLQ topic, retry policy and idempotency keys is **\[V\]**.
- `POST /api/customers/:customerID/orders` carries the customer ID in the path. Whether the handler verifies it against the JWT subject is **\[V\]**; if not, it is an authorization hole that Node must reproduce *or* fix as an explicit Category B change.
- The README’s table of contents lists an “AI Agents & Developer Pair Programming” section that does not appear in the rendered text. Look for agent-instruction files in the repo **\[V\]**.

### 3.4 Known unknowns that gate the design

| # | Question | Why it matters | Where to look |
| --- | --- | --- | --- |
| U1 | Kafka payload format (JSON? protobuf?), keys, headers, trace header names | Wire compatibility | `common/broker`, captured messages |
| U2 | `ReaderConfig`: group IDs, start offset, commit mode (`ReadMessage` auto-commit vs `FetchMessage` + `CommitMessages`) | Delivery semantics | `common/broker` |
| U3 | `WriterConfig`: balancer, acks, retries, auto-topic-create | Partitioning, durability | `common/broker` |
| U4 | Topic list, partition counts, DLQ topics | Mixed-mode ordering | `kafka-topics --describe`, compose |
| U5 | Full proto messages, field numbers, enums, `int64` and `Timestamp` use | Codegen config | `oms.proto` |
| U6 | Consul registration: service names, check type, TTL refresh, deregistration, resolver and balancing | Discovery spike S1 | `common/discovery` |
| U7 | GORM models, tags, soft deletes, types for price (float vs numeric) | Schema parity, money safety | each `*/models` |
| U8 | Locking strategy in stock | Concurrency parity | `stock` |
| U9 | JWT claims, TTLs, refresh-token storage and rotation | Cross-stack token validity | `common/auth`, gateway |
| U10 | OTP generation, storage, expiry, attempt limits, whether OTP travels inside the Kafka event | Security, flow parity | gateway, notification |
| U11 | Google OAuth flow: state/CSRF handling, sandbox logic, admin assignment | Security parity | gateway |
| U12 | Payment link creation, webhook events handled, mock mode, idempotency | Payment parity | payments |
| U13 | Cancel/rollback flow: events, stock restoration | Saga parity | orders, payments, stock |
| U14 | Rate-limit algorithm and keys | Behavioural parity | gateway |
| U15 | Dockerfile (single root Dockerfile with build arg?), compose healthchecks, scaling with Consul instance IDs | Infra parity | `Dockerfile`, compose |
| U16 | Existing Go tests | Reusable oracle | `*_test.go` |
| U17 | Error response JSON shape and HTTP status mapping from gRPC codes | API compatibility | gateway |
| U18 | Frontend API client: base URL, token storage (localStorage vs cookie), polling intervals | Contract surface | `frontend/src/features` |

## 4. Go → Node.js technology mapping

| Concern | Go (documented or likely) | Node.js/TypeScript target | Notes |
| --- | --- | --- | --- |
| HTTP | Gin **\[R\]** | Express 5, `helmet`, `cors`, rate limiter, Zod validation | Reproduce route table and error shape exactly |
| gRPC | `google.golang.org/grpc` **\[R\]** | `@grpc/grpc-js` + generated TS types (`ts-proto` or `@grpc/proto-loader` with typed wrappers) | Keep `package api`; set `longs: String` for `int64` |
| Protobuf codegen | `protoc-gen-go` | `buf` + `ts-proto` (grpc-js output) | Commit the original `.proto` unchanged with a checksum test |
| Kafka | `segmentio/kafka-go` **\[R\]** | `@confluentinc/kafka-javascript` (default) or KafkaJS | Decision D2; set partitioner explicitly |
| Postgres ORM | GORM + AutoMigrate **\[R\]** | Prisma (D3) with `db pull` introspection, or Drizzle | Never redesign tables; schema must diff clean against Go’s |
| Redis | likely `go-redis` **\[I\]** | `ioredis` | Same key names, TTLs, serialization |
| Discovery | Consul API, 1 s TTL checks, round-robin resolver **\[R\]** | Thin client over Consul’s HTTP API (or a maintained npm client) + grpc-js custom resolver | Spike S1 |
| Tracing | OpenTelemetry Go, OTLP HTTP **\[R\]** | `@opentelemetry/sdk-node`, auto-instrumentations for http, express, grpc, pg, ioredis, Kafka client | W3C `traceparent` in Kafka headers; match Go header names **\[V\]** |
| JWT | HS256 **\[R\]** | `jose` or `jsonwebtoken` | Identical claim names and TTLs |
| Passwords | bcrypt **\[R\]** | native `bcrypt` (or `bcryptjs`) | Hashes from Go verify in Node; confirm cost factor |
| Google OAuth | OAuth 2.0 **\[R\]** | `google-auth-library` or `openid-client` | Preserve state/CSRF handling **\[V\]** |
| Payments | Razorpay Go SDK **\[R\]** | `razorpay` npm package, `validateWebhookSignature` | Raw body for webhooks |
| Email | Gmail SMTP TLS **\[R\]** | Nodemailer | Keep log-fallback behaviour |
| Config | `.env` read by Go **\[R\]** | Zod-validated env module, fail-fast | Never log secrets |
| Logging | unknown | `pino` with redaction | Structured JSON |
| Concurrency | goroutines, `context` deadlines | async/await, gRPC deadlines, `AbortSignal`, bounded consumer concurrency | Event-loop blocking is the new risk |
| Tests | `go test` | Vitest, Testcontainers, Supertest, Playwright | Plus the parity harness |
| Build | `go.work`, multi-stage Docker | npm workspaces, multi-stage `node:<LTS>-slim` | Glibc base if native addons are used |
| Task runner | Makefile, PowerShell **\[R\]** | npm scripts, small Node scripts | Cross-platform |

## 5. Repository inspection strategy (design of Phase 0)

*Part 2 of 5: audit design, target architecture and folder structure, dependency-ordered phases.*

### 5.1 Rules for the audit agent

1. Evidence hierarchy: **runtime behaviour beats code, code beats README, README beats memory.** The README is the weakest source.
2. Every finding cites `path:line` or a saved command output. No citation, no finding.
3. “UNKNOWN” is an acceptable answer. A guess is not.
4. The audit records facts, not plans. Plans start in Phase 2.
5. A second, fresh agent session reviews the audit and tries to falsify it (Section 5.6).
6. The Go code is read-only. No edits, no formatting runs, no dependency updates.

### 5.2 Setup

Fork or copy the repository into your own account (Decision D5), create branch `node-migration`, create `node/docs/audit/` and `node/baseline/`. Commit the untouched Go tree as the first commit so the baseline is recoverable.

### 5.3 Static audit steps

| Step | What to inspect and how | Output file |
| --- | --- | --- |
| S1 Workspace | `go.work`, every `go.mod` (module path, Go version), `go list -m all`, directory tree to depth 3 | `01-workspace.md` |
| S2 Entry points | Each `main.go`: startup order, ports, signal handling, graceful shutdown, goroutines started | `02-services.md` |
| S3 HTTP API | All Gin routes (`GET(`, `POST(`, `PUT(`, `DELETE(`, `Group(`, `Use(`), middleware chain per route, binding structs, validation tags, success and error JSON, status codes, CORS, rate limit | `03-http-api.md` plus a draft OpenAPI file |
| S4 gRPC | Copy `oms.proto` verbatim; run `protoc --descriptor_set_out` to get a machine-readable descriptor; per RPC: server implementation, callers, returned status codes, deadlines, interceptors, metadata | `04-grpc.md` |
| S5 Kafka | Every writer and reader construction and every `WriteMessages`, `ReadMessage`, `FetchMessage`, `CommitMessages`. Per topic: key, value encoding and struct, headers, group ID, start offset, commit mode, balancer, acks, retries, DLQ, idempotency, ordering assumptions | `05-kafka.md` |
| S6 Databases | GORM models and tags, hooks, soft-delete fields, `AutoMigrate` calls, indexes, foreign keys, transactions, `clause.Locking`, default values, timestamps, exact column types (especially money) | `06-database.md` |
| S7 Redis | Key patterns, value serialization, TTLs, atomicity of read-modify-write | `07-redis.md` |
| S8 Auth | JWT claims, TTLs, signing, refresh-token creation and storage, bcrypt cost, OTP generation and storage, OAuth state handling, sandbox mode, admin assignment, RBAC middleware | `08-auth.md` |
| S9 Payments | Payment-link creation, webhook route, signature verification, events handled, mock mode, status transitions, idempotency | `09-payments.md` |
| S10 Notifications | Triggers, templates, SMTP settings, fallback logging | `10-notifications.md` |
| S11 Discovery and observability | Consul registration (name, ID, tags, check, TTL refresh, deregistration), resolver and balancer; OTel exporter, propagators, span names, attributes; log format | `11-discovery-observability.md` |
| S12 Infrastructure | Dockerfile (single or per service, build args), both compose files, healthchecks, networks, volumes, `depends_on`, env wiring, scaling behaviour, Kafka topic creation | `12-infra.md` |
| S13 Frontend | Routes, pages, API client, token storage, polling intervals, environment variables, all API calls per screen | `13-frontend.md` |
| S14 Tests | Every `*_test.go`, what it covers, whether it runs | `14-tests.md` |
| S15 Configuration | Every `os.Getenv` or config read, default value, required or optional, per service | `15-env.md` |

### 5.4 Runtime capture (mandatory, not optional)

| Step | Action | Saved to |
| --- | --- | --- |
| R1 | Start the Go stack from the dev compose file plus native services with fresh placeholder secrets; confirm every service is healthy | `baseline/README.md` |
| R2 | `pg_dump --schema-only --no-owner` for each of the four databases | `baseline/schema/*.sql` |
| R3 | Kafka: `kafka-topics.sh --describe`, `kafka-consumer-groups.sh --describe`, and sample messages **with headers** (kcat or Kafka UI) for every topic | `baseline/kafka/` |
| R4 | Consul catalog: service names, instance IDs, checks, tags, meta | `baseline/consul.json` |
| R5 | Redis: after cart operations, `SCAN`, `TYPE`, `TTL`, `GET` of cart keys | `baseline/redis/` |
| R6 | Drive the full order lifecycle (register with OTP, login, add to cart, order, pay via webhook, cancel, admin actions) while recording every HTTP exchange, gRPC call, Kafka message and resulting DB rows | `baseline/recordings/` |
| R7 | Export one complete Jaeger trace to confirm span names and context propagation across HTTP, gRPC and Kafka | `baseline/trace.json` |
| R8 | SMTP: use a local SMTP sink *for tests only* to capture the exact email bodies and subjects | `baseline/mail/` |

### 5.5 Feature inventory format

One row per feature, in `17-feature-inventory.csv`. A feature is any route, RPC, consumer, producer, middleware, scheduled behaviour, UI route, or infrastructure responsibility.

`ID, type, name, source file:line, trigger, inputs, outputs, side effects (DB, Kafka, Redis, email, gRPC), auth and role, error behaviour and status codes, idempotency, existing tests, target Node module, parity test ID, status (NOT_STARTED / IN_PROGRESS / PARITY_PASSED / BLOCKED), blocker notes`

Nothing is deleted from this file. “Blocked” is a status, not an exit.

### 5.6 Dependency map and audit exit gate

Build a graph whose nodes are services and infrastructure and whose edges are typed: sync gRPC (with RPC name), async Kafka (with topic), SQL, Redis, HTTP, SMTP, Razorpay. Mark each edge **verified-in-code** or **verified-at-runtime**. A topological sort of the service edges gives the migration order in Section 7.

**Exit gate for Phase 0:** all questions U1 to U18 from Section 3.4 are resolved or explicitly escalated; every README claim tagged **\[C\]** is either confirmed or recorded as false in `16-discrepancies.md`; a reviewer session has sampled at least 25 findings across all areas and found zero uncited ones.

## 6. Proposed target architecture

### 6.1 Principles

- Same seven services, same ports, same databases, same topics, same proto package, same REST routes. Nothing merged, nothing added.
- Each service owns its database and its Prisma (or Drizzle) schema. Shared packages contain only cross-cutting infrastructure, never domain logic and never database access.
- Contracts are artefacts: the `.proto` is copied byte-for-byte with a checksum test; event schemas and OpenAPI are *derived from recordings*, not invented.
- Every service boots through the same sequence, so behaviour under failure is uniform.

### 6.2 Folder structure

```
repo-root/
  (original Go tree, untouched: cart common frontend gateway kitchen ...)
  node/
    package.json              # npm workspaces
    tsconfig.base.json        # strict, noUncheckedIndexedAccess
    eslint.config.js  vitest.workspace.ts  buf.gen.yaml
    MIGRATION_STATE.md  AGENTS.md
    contracts/
      proto/oms.proto         # verbatim copy + oms.proto.sha256
      events/                 # Zod schemas + JSON examples per topic (from recordings)
      http/openapi.yaml       # derived from audit S3
      db/baseline/*.sql       # pg_dump output from the Go stack
    packages/
      config/                 # Zod env validation, fail-fast, secret redaction
      logger/                 # pino + redaction + trace correlation
      telemetry/              # OTel bootstrap, W3C propagation helpers
      auth/                   # JWT sign/verify compatible with Go
      discovery/              # Consul register/heartbeat + grpc-js resolver
      grpc-kit/               # server bootstrap, client factory, deadlines, error mapping, health
      messaging/              # producer/consumer wrappers, retry, DLQ, trace headers
      contracts-ts/           # generated proto types (do not hand-edit)
      testkit/                # Testcontainers helpers, golden-master tooling
    services/
      gateway/ orders/ payments/ stock/ kitchen/ cart/ notification/
        src/ (main.ts, app/, domain/, infra/, transport/)
        prisma/ (schema.prisma)  test/  Dockerfile
    infra/
      compose.node.yml  compose.mixed.yml  compose.infra.yml
    tools/
      golden-master/  parity/  scripts/
    docs/
      audit/  architecture/  api/  grpc/  kafka/  database/  ops/
  frontend/                   # reused in place, not copied
```

### 6.3 Service bootstrap and shutdown order

Startup: config → logger → telemetry → database → Redis (if used) → Kafka producers → gRPC server and/or HTTP server → Kafka consumers → Consul registration last (so traffic arrives only when the service is ready).

Shutdown on `SIGTERM`: Consul deregistration first → stop accepting new work (`tryShutdown` for gRPC, `server.close` for HTTP) → pause consumers, finish in-flight messages, commit offsets → flush producers → close DB and Redis → flush OTel → exit. A hard timeout forces exit with a logged reason.

## 7. Migration phases in dependency order

The original phase list in your brief is sound, but two things must move. **Parity tooling must exist before any Node service** (otherwise nothing can be proven), and **risk spikes must precede the shared libraries** (otherwise the libraries encode unproven assumptions). Services are migrated in topological order of their dependencies using the strangler approach.

### P0 — Audit and runtime baseline

**Objective:** turn every **\[C\]**, **\[I\]**, **\[V\]** into a verified fact. **Work:** Section 5. **Depends on:** nothing. **Tests:** reviewer-session falsification. **Accept:** exit gate in 5.6. **Deliver:** `docs/audit/*`, `baseline/*`, feature inventory, dependency map.

### P1 — Parity harness (before any Node code)

**Objective:** a repeatable way to prove equivalence. **Work:** build `tools/golden-master`: a recorder and replayer for HTTP (against gateway), gRPC (against each service), and Kafka (inject an event, observe resulting events and DB rows), plus normalizers for volatile fields (UUIDs, timestamps, tokens, payment links). Run the suite against the **Go** stack and commit the recordings. **Depends on:** P0. **Tests:** the suite passes 3 consecutive runs against Go (flakiness gate). **Accept:** recordings cover every inventory row of type endpoint, RPC and consumer. **Deliver:** harness, recordings, `docs/parity.md`.

### P2 — Contracts freeze

**Objective:** make contracts immutable inputs. **Work:** copy `oms.proto` verbatim with SHA-256; derive Zod event schemas and sample payloads from captured Kafka messages; derive OpenAPI from audit S3 and recordings; commit `pg_dump` baselines. **Tests:** checksum test fails on any proto edit; every recorded message validates against its schema. **Accept:** contracts reviewed against inventory. **Deliver:** `contracts/`.

### P3 — Monorepo and TypeScript foundation

**Objective:** buildable empty workspace. **Work:** npm workspaces, strict TS (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), ESLint, Prettier, Vitest, `engines` pinned to the verified LTS, lockfile committed, `npm ci` reproducible, dependency audit in CI script. **Accept:** `npm run build && npm test && npm run lint` pass on a clean clone. **Deliver:** workspace skeleton with seven empty service packages.

### P4 — Risk spikes (time-boxed, throwaway code allowed, results documented)

- **S1 Consul + grpc-js:** register a Node service in Consul with a TTL check; resolve and round-robin across two instances; survive instance removal; interoperate with a *Go* service and a Go client. Pass/fail documented.
- **S2 Kafka client:** produce from Node and consume in Go and the reverse, using the real topics; verify headers, keys, partition assignment parity, commit-after-process, rebalance behaviour; choose the client (D2).
- **S3 Database layer:** introspect the Go-created Postgres schema; show the generated model reproduces it; run a row-locked decrement under 50 concurrent transactions without oversell; confirm money type handling (D3).
- **S4 Razorpay webhook:** verify a signed webhook using the raw body in Express; reject a tampered body.
- **S5 Token and hash compatibility:** verify a Go-issued JWT and Go-created bcrypt hash in Node, and the reverse.

**Accept:** each spike has a written verdict and, if it fails, a fallback. Do not start P5 with an unresolved spike.

### P5 — Shared packages

**Objective:** build the cross-cutting packages from spike results: `config`, `logger`, `telemetry`, `auth`, `discovery`, `grpc-kit`, `messaging`, `contracts-ts`, `testkit`. **Tests:** unit tests per package; `discovery` and `messaging` also get integration tests with Testcontainers. **Accept:** a trivial “echo” service built from the packages registers in Consul, serves gRPC, consumes and produces Kafka, emits a trace, and shuts down gracefully. **Deliver:** packages and `docs/architecture/platform.md`.

### P6 — Infrastructure and Docker

**Work:** `compose.infra.yml` equivalent to the Go dev compose (Kafka KRaft, Kafka UI, Consul, Redis, four Postgres, Jaeger); `compose.mixed.yml` where each service can be switched between the Go image and the Node image with a profile; multi-stage Dockerfiles using a glibc-based slim image if native addons are used; non-root user; healthchecks. **Accept:** `docker compose up` brings up the Go-only stack and a mixed stack; the parity suite passes on Go-only inside Compose.

### P7 — Service migration, one swap at a time

Order derived from dependencies **\[verify against P0 dependency map\]**: **stock → cart → orders → payments → kitchen → notification → gateway**. For each service the loop is identical:

1. Port the service against the frozen contracts, with traceability comments pointing to Go `file:line` and inventory IDs.
2. Unit and integration tests (Testcontainers).
3. **Swap test:** replace the Go container with the Node container in the mixed stack, run the full parity suite plus the unmodified frontend smoke test.
4. Failure injection: kill the service mid-flow, restart, confirm no lost or duplicated business effect.
5. Update the inventory rows to `PARITY_PASSED`, commit, tag `p7-<service>-done`.

Do not start the next service until the swap test is green. Section 8 gives per-service detail.

### P8 — Frontend integration

Run the unmodified frontend against the Node gateway: Playwright covering registration with OTP, login, Google flow (sandbox mode if retained), browse, cart, checkout, payment completion, cancellation, admin console. **Accept:** zero frontend source changes. Any needed change is a Category B contract break, documented and approved by you.

### P9 — Observability and hardening

Implement the Category A improvements from Section 11, verify distributed tracing end to end, add health and readiness endpoints, structured logging with redaction, dependency audit, container hardening. **Accept:** one Jaeger trace spans browser request → gateway → orders → stock gRPC → Kafka → payments → Kafka → kitchen, stock, notification.

### P10 — Full-Node verification

All-Node stack from a clean clone: Compose startup test, full parity suite, end-to-end lifecycle, chaos scenarios (broker restart, service restart, duplicate message, poison message, Postgres restart, Consul restart), load smoke test, shutdown-under-load test. **Accept:** Section 15 definition of done.

### P11 — Documentation and release

All deliverables from your brief, with Mermaid diagrams, plus the migration notes: compatibility matrix, Category B decision log, known limitations, rollback instructions. **Accept:** a new developer starts the stack from the README alone.

## 8. Microservice-by-microservice plan

*Part 3 of 5: service plans, database strategy, gRPC and Kafka compatibility, improvements.*

Order below is the proposed migration order. Statements tagged **\[V\]** must be confirmed in Phase 0 before the service is started. Every service uses the same bootstrap and shutdown sequence from Section 6.3 and the same swap test from Phase 7.

### 8.1 stock (first: it has no outbound gRPC)

- **Responsibility \[R\]:** gRPC server for `CheckIfItemIsInStock`, `GetItems`, `CreateItem`, `UpdateItem`; consumes `order.paid` and permanently deducts quantities using row-level locking; PostgreSQL `stock.items`.
- **Node traps:** Prisma needs `SELECT … FOR UPDATE` through `$queryRaw` inside an interactive transaction; lock multiple items in a consistent order (ascending ID) to avoid deadlocks; duplicate `order.paid` delivery must not deduct twice (check whether Go guards this **\[V\]**); `int64` and decimal price handling; gRPC status codes must match Go.
- **Acceptance:** contract tests in both directions (Go orders → Node stock, Node client → Go stock); 50 concurrent deductions never oversell and never deadlock; duplicate-event test; parity recordings green; swap test green.

### 8.2 cart

- **Responsibility \[R\]:** gRPC `CartService` on Redis key `cart:<customer_id>` with TTL.
- **Node traps:** identical key names, JSON layout and TTL behaviour (does a write refresh the TTL? **\[V\]**); read-modify-write races (Go may be non-atomic; if so replicate first, then make atomic with a Lua script or `WATCH/MULTI` as a Category A change); `ioredis` reconnect behaviour.
- **Acceptance:** Go gateway ↔ Node cart and Node gateway ↔ Go cart both work; byte-level comparison of Redis values after identical operation sequences.

### 8.3 orders

- **Responsibility \[R\]:** gRPC server `OrderService` (`CreateOrder`, `GetOrder`, `UpdateOrder`); calls `StockService.CheckIfItemIsInStock`; inserts order and items as `pending`; produces `order.created`; consumes `order.paid`; participates in cancellation “Saga rollback” **\[C\]**.
- **Verify first:** whether order insert and Kafka publish are atomic or a dual write **\[V\]**; who calls `UpdateOrder` **\[I: payments\]**; how cancellation propagates (topics, stock restoration) **\[V\]**; whether customer ID is authorized against the token **\[V\]**.
- **Node traps:** the DB-commit-then-publish failure window must be reproduced faithfully first, and only afterwards improved with an outbox (Category A, flag-controlled); the consumer group ID must be the same as Go’s.
- **Acceptance:** create, get, update, cancel parity; kill the service between commit and publish and document the observed behaviour for both stacks; Go stock ↔ Node orders interoperability.

### 8.4 payments

- **Responsibility \[R\]:** consumes `order.created`, creates a Razorpay payment link, persists it, handles Razorpay webhooks, produces `order.paid`; has an “in-memory mock”.
- **Verify first:** whether payments exposes HTTP (webhook route) directly or through the gateway **\[V\]**; which webhook events are handled; idempotency of link creation and of webhook handling; how the link reaches the order record **\[I: UpdateOrder\]**; mock-mode triggers (D1).
- **Node traps:** webhook signature is computed over the **raw body**, so mount `express.raw` on that route *before* any JSON parser; compare signatures in constant time (the SDK helper does); amounts in paise as integers; Razorpay retries webhooks, so handling must be idempotent; respond 2xx quickly and do work safely.
- **Acceptance:** signed-fixture webhook tests (valid, tampered, replayed, unknown event); duplicate `order.created` yields one link; tests use Razorpay test mode with rotated keys, never the keys from the README.

### 8.5 kitchen

- **Responsibility \[R\]:** consumes `order.paid` and dispatches the order. What “dispatch” means (log line? state? call?) is **\[V\]**; it has no documented database.
- **Node traps:** deceptively small; reproduce *exactly* what Go does, including side effects. Reuse the Go consumer group ID so committed offsets carry over at the swap.
- **Acceptance:** same observable effect per `order.paid` event; no reprocessing of historical offsets after the swap.

### 8.6 notification

- **Responsibility \[R\]:** consumes `order.paid`, `user.otp_requested`, `user.registered`; sends OTP, welcome and confirmation emails through Gmail SMTP (TLS, port 587); falls back to terminal logging when SMTP is unconfigured.
- **Verify first:** template bodies and subjects (copy byte-for-byte from Go), whether the OTP is in the Kafka payload (**sensitive**), retry or duplicate-send behaviour.
- **Node traps:** Nodemailer transport options for Gmail (STARTTLS on 587), never log the OTP or SMTP password, keep the log-fallback behaviour, avoid sending duplicates on rebalance.
- **Acceptance:** compare captured emails (normalized) against the baseline from step R8; behaviour with empty SMTP settings matches Go.

### 8.7 gateway (last: it depends on everything and is the contract the frontend sees)

- **Responsibility \[R\]:** 19 REST routes; JWT access and refresh tokens; registration with OTP; login; Google OAuth (with Dev Sandbox); admin role assignment by email; RBAC; rate limiting; gRPC clients for cart, orders and stock; Kafka producer for `user.otp_requested` and `user.registered`; users table in PostgreSQL; admin analytics that includes microservice health **\[R\]**.
- **Node traps:** Gin binding and validation semantics differ from Zod (unknown fields, type coercion, empty bodies, trailing slashes); Express 5 path-matching differences; the error JSON shape and status mapping from gRPC codes must be copied from Go; `trust proxy` and the rate-limit key; CORS and cookie-versus-Bearer behaviour **\[V\]**; Google OAuth `state` handling **\[V\]**; bcrypt must not block the event loop; analytics health data likely comes from Consul **\[I\]**.
- **Acceptance:** full parity suite; token interchange (Go-issued access and refresh tokens accepted by the Node gateway, and the reverse); unmodified frontend end-to-end tests; rate-limit parity test.

## 9. Database migration and compatibility strategy

**Core idea: there is no data migration.** The Node services attach to the same schemas the Go services created. That keeps rollback to a container swap.

1. **Truth is the dump.** The `pg_dump --schema-only` from the running Go stack (step R2) is the canonical schema, not the README table and not the GORM models.
2. **Introspect, do not redesign.** Generate the model from the live schema (`prisma db pull`, or Drizzle introspection). Use `@@map` and `@map` to give TypeScript-friendly names without changing table or column names. No renames, no type changes, no new constraints on existing tables.
3. **Mixed-mode migration rule.** While any Go service still runs, Node services **never** run schema migrations. Go’s `AutoMigrate` is still the schema owner. After Go is retired, migrations run as an explicit one-shot job, not at application startup.
4. **Schema equivalence test.** Create database A with the Go `AutoMigrate`, database B with the Node baseline migration, normalize and diff `pg_dump` output. The diff must be empty or listed in `docs/database/known-diffs.md`.
5. **GORM-specific traps to check:** soft deletes (`deleted_at` is filtered automatically by GORM; Prisma does not, so every query needs the filter), automatic `created_at`/`updated_at` handling (database default versus application-set), `gorm.Model` embedded fields, uint auto-increment IDs (the README’s `{ id: '1' }` suggests numeric IDs **\[I\]**), pluralized table names, JSON columns.
6. **Money.** If prices are `float` or `numeric`, map to a decimal type or integer minor units in code; never use JavaScript floating-point arithmetic on money. Serialize exactly as Go did (number versus string) so the frontend sees no change.
7. **BigInt.** Prisma returns `bigint` for `BIGINT`; JSON serialization throws on it. Define one explicit conversion rule per field that matches Go’s JSON output.
8. **Additive tables only.** The only permitted schema additions are service-local tables for idempotency (`processed_events`) and outbox. They are ignorable by the Go services.
9. **Redis.** Same key names, value layout and TTL; verified by diffing Redis contents after identical operation sequences.

## 10. gRPC and Kafka compatibility strategy

### 10.1 gRPC

- **Verbatim proto, same package.** Keep `package api;` so method paths (for example `/api.StockService/GetItems`) are identical. A checksum test guards the file.
- **Codegen.** `buf` with `ts-proto` (grpc-js output). Configure `int64` as string, keep proto3 presence semantics. Generated code lives in `contracts-ts` and is never hand-edited.
- **Interop matrix.** For every RPC test four combinations: Go→Go (baseline), Go→Node, Node→Go, Node→Node, including error paths. A single unsupported combination blocks the swap.
- **Status codes and messages.** Domain errors map to the same gRPC codes Go returns **\[V\]**; contract tests assert code and message pattern.
- **Deadlines.** Every client call gets an explicit deadline (value from the audit, otherwise a documented default). A missing deadline in Go is recorded, and the Node default is a Category A improvement.
- **Metadata and options.** Preserve auth or trace metadata, message size limits and keepalive settings from the Go code.
- **Discovery.** Clients dial `consul:///<service-name>` through a custom grpc-js resolver with a `round_robin` policy; the resolver refreshes from Consul health data and copes with an empty set. **Heartbeat hazard:** with a 1-second TTL **\[R\]**, any event-loop stall above one second (GC pause, CPU-bound work) makes Consul mark the instance critical and removes it from rotation. Run the heartbeat on a dedicated timer in a worker thread, or lengthen the TTL (an ops-level change documented as Category A), and test it under load.
- **Unique instance IDs.** The README documents `--scale orders=2` **\[R\]**; instance IDs must include hostname and port or scaled replicas overwrite each other in Consul.

### 10.2 Kafka

- **Wire format is the contract.** Reproduce field names, casing, number and timestamp formats, keys and header names exactly, as observed in captured messages. Consumers are tolerant readers (ignore unknown fields, require known ones). Producer output is validated against the Zod schema in tests.
- **Partitioner parity.** `kafka-go` writers pick a balancer (round-robin, least-bytes, hash with FNV-1a, CRC32, or Murmur2) **\[V\]**. The Node client must use the same algorithm for keyed topics. librdkafka offers `fnv1a` and `murmur2` partitioners, and KafkaJS accepts a custom partitioner function. Test: the same key goes to the same partition from the Go and the Node producer. If this cannot be matched, per-key ordering is at risk during mixed operation and the topic’s producer must be swapped atomically with its consumers.
- **Start offset parity.** `kafka-go` readers commonly start from the first offset for a new group, while librdkafka defaults to `latest` **\[V\]**. A mismatch silently drops events produced while no Node consumer had committed offsets. Set `auto.offset.reset` (or `fromBeginning`) explicitly to match Go.
- **Consumer group continuity.** Reuse the exact Go group IDs so committed offsets carry over at a swap. Never run a Go and a Node consumer in the same group at the same time except in a deliberate test.
- **Commit semantics.** Process first, commit after success, with auto-commit disabled and bounded concurrency. Compare against the Go reader’s actual commit mode **\[V\]** and document any difference.
- **Retry and dead-letter.** If Go already retries or dead-letters, reproduce topic names, envelope and limits. If it does not, adding retry-with-backoff and a `<topic>.dlq` topic is a Category A reliability change controlled by a flag and approved by you, because it changes failure-path behaviour only.
- **Idempotency.** Dedupe on a stable event identity: an event ID if the payload has one, otherwise a business key (for example order ID plus event type). Do **not** add an ID field to payloads without a Category B decision.
- **Tracing.** Inject and extract W3C `traceparent` in Kafka headers using the same header names as Go **\[V\]**.
- **Mixed-mode matrix.** For every topic test Go producer → Node consumer and Node producer → Go consumer, asserting the same database effect.
- **Topic provisioning.** Whether topics are auto-created or created by an init job **\[V\]**; replicate partition count and replication factor.

## 11. Engineering improvements, classified

**Category A:** invisible to clients and to other services. No change to API, event, proto or schema contracts, auth rules or happy-path business outcome. May improve failure-path robustness. Implemented in Phase 9 unless it is needed earlier, each one logged.

**Category B:** anything that changes a contract, an authorization rule, a business outcome, or a documented behaviour. **Never implemented silently.** Logged in `docs/migration/category-b-decisions.md` with impact, options and your approval.

| ID | Improvement | Cat. | Note |
| --- | --- | --- | --- |
| A1 | Strict TypeScript everywhere | A | `strict`, no `any` without justification |
| A2 | Input validation with Zod | A | **Only as strict as Go.** Stricter than Go is B6 |
| A3 | Central fail-fast config module | A | Validates env at startup; no secret values in errors |
| A4 | Structured logging with redaction | A | `pino`; redact tokens, OTPs, passwords, card or payment secrets |
| A5 | Graceful shutdown | A | Order in Section 6.3 |
| A6 | gRPC deadlines on every client call | A | Values documented |
| A7 | Consumer idempotency (dedupe table) | A | Service-local table |
| A8 | Retry with backoff and DLQ | A | Flag-controlled, if Go lacks it |
| A9 | Transactional outbox for orders and payments publishes | A | After parity; flag; same events |
| A10 | Health and readiness endpoints | A | Additive paths or separate port |
| A11 | Docker: multi-stage, non-root, healthchecks, layer caching | A | Glibc base if native addons |
| A12 | OpenAPI generated from schemas | A | Documentation only |
| A13 | Automated test suites and CI script | A | See Section 12 |
| A14 | Dependency pinning, `npm audit`, lockfile discipline | A | Exact versions for native addons |
| A15 | Consul heartbeat resilience | A | Worker-thread timer or longer TTL, documented |
| A16 | Ordered row locking in stock | A | Prevents deadlocks |
| A17 | Secrets only via environment or files, `.env.example` only | A | Never committed |
| A18 | Async, non-blocking bcrypt | A | Same hash format and cost |
| B1 | Disable sandbox login and payment mock outside dev | **B** | Security; see D1 |
| B2 | Enforce `customerID` equals token subject | **B** | If Go lacks it |
| B3 | Real stock reservation instead of check | **B** | Changes oversell behaviour |
| B4 | Stronger JWT secret policy or RS256 | **B** | Invalidates existing tokens |
| B5 | Refresh-token rotation and revocation | **B** | If Go lacks it |
| B6 | Stricter validation than Go | **B** | Changes accepted inputs |
| B7 | OTP hashing, attempt limits, OTP removed from Kafka payload | **B** | If Go lacks it |
| B8 | Change error response format | **B** | Frontend impact |
| B9 | Tighter CORS or rate-limit values | **B** | Behavioural |
| B10 | Webhook replay protection beyond signature | **B** | If Go lacks it |
| B11 | Add event IDs or fields to Kafka payloads | **B** | Additive but still a contract change |
| B12 | Change any column type, name or constraint | **B** | Breaks mixed mode |

## 12. Testing and verification strategy

*Part 4 of 5: testing, risk register, Git and rollback, definition of done.*

Test doubles (a fake Razorpay HTTP server, an SMTP sink, a stub OAuth server) are allowed **inside automated tests**. Your “no mocks” rule applies to the delivered product, not to the test suite.

### 12.1 Differential (parity) testing: the central technique

1. The recorder runs the scenario library against the **Go** stack and stores HTTP exchanges, gRPC calls, Kafka messages and resulting database and Redis state.
2. The replayer runs the identical scenarios against the Node stack (mixed or all-Node).
3. A normalizer masks legitimately volatile values (IDs generated at runtime, timestamps, tokens, payment links, trace IDs) and nothing else.
4. A diff report lists every difference. Each allowed difference must reference an entry in the Category A or B log. An unexplained diff fails the run.
5. Gate: three consecutive green runs, to expose flakiness in the harness itself.

### 12.2 Test layers

| Layer | What it proves | Tools | Gate |
| --- | --- | --- | --- |
| Unit | Domain rules, mappers, validators, error mapping | Vitest | Per package, run on every commit |
| Database integration | Schema equivalence with Go, soft-delete filters, money and BigInt handling, concurrent row-locking (50 parallel deductions, no oversell, no deadlock) | Vitest, Testcontainers Postgres | Before each service swap |
| gRPC contract | Proto checksum; Go→Node, Node→Go, Node→Node for every RPC including error codes and deadlines | grpc-js, Go test clients from the original repo | Blocks swap |
| Kafka | Producer output validates against schema; consumer idempotency; same-key partition parity; offset-reset parity; commit-after-process; rebalance; poison message to DLQ (if flagged on); Go↔Node matrix per topic | Testcontainers Kafka (KRaft), kcat | Blocks swap |
| Authentication | Go token accepted by Node and the reverse; login, refresh, OTP success, expiry and wrong-code paths; Google flow against a stub OAuth server; admin assignment; RBAC matrix (every route × every role); rate limiting | Vitest, Supertest | Blocks gateway swap |
| Payment webhook | Valid signature, tampered body, replayed event, unknown event, duplicate `order.created`, raw-body handling | Vitest with signed fixtures | Blocks payments swap |
| API compatibility | Golden HTTP recordings replayed against the Node gateway; JSON structure, status, relevant headers | Parity harness, OpenAPI validation | Blocks gateway swap |
| End-to-end lifecycle | Register → OTP → login → cart → order → payment link → webhook paid → stock deduction, kitchen dispatch, email; plus cancellation and admin actions; assertions in all four databases, Redis, Kafka and the mailbox | Playwright driving the **unmodified frontend**, plus API-level scripts | Phase 8 and 10 |
| Compose startup | From a clean clone: `docker compose up` reaches healthy within a documented time; `down -v` then `up` works; scaling to two replicas works | Shell/Node script | Phase 6 and 10 |
| Service discovery | Register, deregister, kill an instance, round-robin spread over replicas, heartbeat under a deliberate event-loop stall | Custom test with Consul API | Phase 5 and 10 |
| Distributed tracing | One trace ID spans gateway, orders, stock, payments, kitchen, notification; Kafka header propagation; queried via the Jaeger API | Jaeger HTTP API | Phase 9 |
| Resilience | Restart Kafka, Postgres, Redis, Consul and each service mid-flow; duplicate and out-of-order events; slow dependency hitting a deadline; shutdown under load | Compose, scripted faults | Phase 10 |
| Security hygiene | No secrets or OTPs in logs (log-scraping test), `gitleaks` clean, `npm audit` reviewed, container runs as non-root | gitleaks, npm audit, optionally Trivy | Phase 9 and 10 |
| Performance smoke | No errors under moderate load; p95 recorded against the Go baseline (informational, not a gate unless you set one) | autocannon or k6 | Phase 10 |

## 13. Risk register

| ID | Risk | L | I | Mitigation | Early signal |
| --- | --- | --- | --- | --- | --- |
| R1 | Consul-driven client-side load balancing in grpc-js proves flaky | M | H | Spike S1; fallback to Consul’s DNS interface with grpc-js’s DNS resolver and `round_robin`; last resort a polling resolver | Spike fails or instances flap |
| R2 | Partitioner mismatch breaks per-key ordering in mixed mode | M | H | Match the Go balancer explicitly; partition-parity test; swap producer and its consumers together if impossible | Same key lands on different partitions |
| R3 | Offset-reset mismatch drops events at a swap | M | H | Explicit earliest/latest matching Go; reuse group IDs; swap test with in-flight events | Consumer lag shows jump to end |
| R4 | Dual-write window (DB commit then publish) behaves differently or regresses | M | M | Reproduce first; fault-injection test on both stacks; outbox later behind a flag | Orders without events after a crash |
| R5 | Schema drift, soft-delete or timestamp differences between GORM and the Node layer | M | H | Introspect, never redesign; schema-diff test; query audit for `deleted_at` | Diff not empty |
| R6 | Money and BigInt serialization differences | M | H | Decimal or integer minor units; explicit JSON rules; golden comparison of amounts | Off-by-paisa values, JSON errors |
| R7 | Webhook signature failures from body parsing | H | H | Raw-body route first; spike S4 | Valid fixtures rejected |
| R8 | JWT or bcrypt incompatibility strands existing users | L | H | Spike S5; token interchange tests | Go token rejected |
| R9 | Hidden Go behaviour never captured | M | H | Runtime capture; reviewer session; inventory coverage check; reading Go tests | Parity diffs on edge paths |
| R10 | Agent drift: scope creep, fabrication, “done” claims without evidence | H | H | Constitution; evidence-based completion; small phases; human review gates; reviewer agent | Claims without test output |
| R11 | Context loss across long agent sessions | H | M | `MIGRATION_STATE.md`; phase-scoped prompts; re-read protocol at session start | Agent re-asks settled decisions |
| R12 | Secret leakage (README credentials, committed `.env`) | H | H | Rotate now; gitleaks pre-commit; placeholders only | Scanner hits |
| R13 | Native addons fail in Docker or on Windows (Kafka client, bcrypt) | M | M | Prebuilt binaries, glibc slim image; fallbacks `bcryptjs` and KafkaJS | Build errors, musl issues |
| R14 | Event-loop blocking (CPU work, big JSON, sync crypto) | M | M | Async crypto; event-loop-lag metric; heartbeat isolation | Consul flapping, latency spikes |
| R15 | Frontend needs a change after all | L | M | Treat as Category B contract break; fix in Node first | Playwright failures in gateway paths |
| R16 | Flaky parity tests erode trust | M | M | Normalizers; deterministic fixtures; three-run gate | Intermittent diffs |
| R17 | Windows and Linux differences (PowerShell scripts, line endings, Docker Desktop) | M | L | Port scripts to Node; `.gitattributes`; test in Linux containers | Scripts fail on one OS |
| R18 | Unmaintained npm libraries (Kafka client, Consul client) | M | M | Check publish dates before adoption; thin in-house wrappers around stable protocols | No release in 12+ months |
| R19 | Razorpay test-mode access or webhook reachability for E2E | M | M | Rotated test keys; local signed fixtures for automated runs; tunnel only for manual check | Cannot receive real webhook |
| R20 | Scope: seven services plus infra in one effort | M | H | Strangler order; one tag per service; stop-and-report rule | A phase exceeds its budget twice |

## 14. Git, backup and rollback strategy

**Branching.** Work in your own fork. `main` is never touched. Long-lived `node-migration`; short-lived `phase/p<N>-<name>` branches merged after your review. Tag every milestone: `p0-audit-done`, `p1-parity-baseline`, `p4-spikes-done`, `p7-stock-done`, `p7-cart-done`, and so on.

**Commit discipline.** Small commits with conventional prefixes. `MIGRATION_STATE.md` and the feature inventory are updated in the same commit as the work they describe. Commit before every risky operation, not just after.

**Go tree immutability guard.** A script and pre-commit hook fail if any file outside `node/` (and `.gitignore`) differs from the first commit. This enforces “never delete or modify the original” mechanically, not by promise.

**Backups.** After each phase: `git bundle create` to a folder outside the workspace; `pg_dump` of each database before destructive tests; compose volumes never pruned without a dump. Only `.env.example` is ever committed.

**Rollback levels.**

| Level | Action | Why it works |
| --- | --- | --- |
| Code | `git reset --hard <tag>` or `git revert` | Tags exist at every green milestone |
| Service | Switch the compose profile back to the Go image | Schemas and contracts are unchanged, so Go resumes |
| Messaging | Go consumer resumes with the same group ID from committed offsets; `kafka-consumer-groups --reset-offsets` for recovery | Group IDs are preserved |
| Data | Restore the pre-test `pg_dump` | Taken before destructive tests |

## 15. Definition of done

The migration is done only when **all** of the following hold, each backed by saved test output:

1. Every row of the feature inventory is `PARITY_PASSED`, or `BLOCKED` with an exact, approved blocker note. No silent skips.
2. All seven services run as Node/TypeScript; the all-Node stack has no runtime dependency on any Go binary.
3. `git diff` against the original `frontend/` is empty, and the Playwright suite passes against the Node gateway.
4. The `.proto` checksum matches the original, and the gRPC interop matrix is green for every RPC.
5. Every Kafka topic passes the Go↔Node matrix; consumer group IDs, start offsets and commit semantics match the audit.
6. The schema-equivalence test passes, or every difference is listed and approved.
7. The parity suite is green three times in a row on the all-Node stack from a clean clone, with each allowed difference linked to a log entry.
8. Auth, RBAC, rate-limit, webhook and idempotency suites are green.
9. The chaos suite is green: no lost or double-applied business effect after any single fault.
10. A single trace spans browser request → gateway → orders → stock → payments → kitchen, stock and notification.
11. No secrets in the repository or logs (`gitleaks` clean, log-scraping test green); the credentials exposed in the original README have been rotated (you confirm).
12. The Category B log is complete, and nothing from it was implemented without your recorded approval.
13. `docker compose up` from a clean clone becomes healthy within the documented time.
14. All documentation deliverables from your brief exist and a fresh reader can run the stack from the README.
15. The Go-tree immutability check passes.
16. `npm ci` reproduces the build; `npm audit` has no unreviewed high or critical findings.
17. You personally complete the demo script: register, order, pay, cancel, admin inventory change.

## 16. Master instruction pack for Google Antigravity

*Part 5 of 5: how to run Antigravity, the constitution file, the state file, and the phase prompts.*

### 16.1 Before you start (human checklist)

1. **Rotate** the Razorpay test key and webhook secret, and the JWT secret, that appear in the original README. Use new values only in your local, uncommitted `.env`.
2. Fork or copy the repository into your own account; create branch `node-migration`; make the Go tree the first commit.
3. Export this document as Markdown into `node/docs/migration/PLAN.md` so the agent can read it.
4. Answer D1 to D5 (Section 2) in `node/docs/migration/decisions.md`. Unanswered means the agent must stop and ask.
5. Check Docker Desktop has enough memory for Kafka, Consul, Redis, four Postgres instances, Jaeger and seven services (plan for 8 GB or more).
6. Create a Razorpay **test-mode** account setup and a Gmail app password only if you want real end-to-end email and payments; automated tests do not need them.

### 16.2 How to run it (the part that protects your one attempt)

- **Do not paste one giant prompt and walk away.** Place the constitution in the workspace (`node/AGENTS.md`, and also in Antigravity’s workspace rules if your version supports them; I have not verified the current rules folder convention, so check Antigravity’s own documentation). Then run **one fresh conversation per phase**, each starting with the kickoff prompt below.
- Prefer a planning mode with a reviewable plan, if your version offers one, for P0, P4 and every P7 service. Read the plan before approving.
- Keep terminal approval on for destructive commands (`rm -rf`, `docker volume prune`, `git reset --hard`, `git push --force`).
- **Human gates** (you review and approve before the next phase): after P0, P1, P2, P4, each P7 swap, P8, P10.
- If an agent session goes wrong, you reset to the last tag. That is why tags exist.

### 16.3 The constitution: copy everything from here to the end of Section 16.3 into `node/AGENTS.md`

---

# AGENTS.md: STRATUM Go → Node.js/TypeScript migration constitution

## 1. Mission

Rebuild the Go microservices application in this repository as Node.js + TypeScript, **changing the implementation technology only**. Keep every microservice, endpoint, gRPC contract, Kafka topic and event, database responsibility, authentication feature, payment integration, notification, frontend capability and infrastructure component functionally equivalent. The original Go code is the source of truth. The full plan is in `docs/migration/PLAN.md`; follow it. This file wins over any conflicting instruction in a prompt unless the human explicitly overrides it in writing in `docs/migration/decisions.md`.

## 2. Evidence rules (anti-fabrication)

1. Evidence hierarchy: runtime behaviour > Go source > README. Cite `path:line` or a saved command output for every claim about the original.
2. Never invent missing details. If something cannot be determined, write `UNKNOWN`, record it in `docs/audit/16-discrepancies.md`, and ask.
3. Tag claims in documentation as VERIFIED (with citation), CLAIM (unverified), or UNKNOWN.
4. Never mark anything complete without saved evidence: test output, a diff report, or a recorded run. “The server starts” is not evidence of completion.
5. If something cannot be done, document the exact blocker (what was tried, error output, options). Never pretend it works and never silently skip a feature.

## 3. Hard prohibitions

- Never delete, edit, reformat or move any file outside `node/` (except adding to `.gitignore` if approved). The Go tree is read-only reference. A guard script enforces this; do not bypass it.
- Never merge services, add new microservices, or replace Kafka or gRPC communication with REST.
- Never share a database between services; never query another service’s database.
- Never modify the `.proto` file (checksum-protected), Kafka topic names, event payload shapes, REST routes or response shapes, column names or types.
- Never use mocks or stubs in place of real integrations in runtime code. Test doubles are allowed only inside automated tests. Any dev-only mode that exists in the original (Dev Sandbox login, payment mock) is handled strictly per `decisions.md` D1; if D1 is unanswered, stop and ask.
- Never hardcode credentials. Never copy secret values from the README, `.env` files or git history. Only `.env.example` with placeholders is committed. Never log secrets, tokens, OTPs, passwords or payment secrets.
- Never run destructive commands (`rm -rf` outside build directories, `docker volume prune`, `docker system prune`, `git reset --hard`, force pushes) without explicit human approval.
- Never implement a Category B change (Section 6) without recorded approval.
- Never disable, skip or weaken a test to make it pass.

## 3a. Session protocol

**Start of every session:** read this file, `docs/migration/PLAN.md`, `docs/migration/decisions.md`, `MIGRATION_STATE.md`, and the feature inventory. State in one paragraph where the project stands and which phase you are executing. Do only that phase. **During work:** small steps; run tests after each step; commit after each green step with a conventional message; update `MIGRATION_STATE.md` and inventory rows in the same commit. **End of every session:** run the phase acceptance checks; write results to `docs/migration/phase-reports/<phase>.md` (what was done, evidence links, failures, open questions, Category A/B items, next steps); tag the commit only if acceptance passes; make a `git bundle` backup; stop.

## 4. Contracts

- **gRPC:** `contracts/proto/oms.proto` is a byte-for-byte copy of the original with a checksum test. Keep `package api;`. Same service names, RPC names, message names, field numbers and types. Same status codes for the same errors.
- **Kafka:** same topic names, key choice, header names, JSON field names, casing, number and timestamp formats, consumer group IDs, start-offset behaviour and commit semantics. Derive schemas from captured messages, not imagination. Match the producer partitioner to the original. Consumers tolerate unknown fields.
- **HTTP:** same routes, methods, status codes, response bodies and error shape, CORS and auth behaviour. The frontend must work unmodified.
- **Database:** Node services attach to the same schemas the Go services created. Introspect; do not redesign. Do not run migrations from Node services while any Go service still owns the schema. Only additive service-local tables (`processed_events`, `outbox`) are permitted.
- Any suspected contract change: stop, document the compatibility impact, ask.

## 5. Technology decisions

Node.js: the Active LTS line verified at nodejs.org at the start of P3, recorded in `decisions.md`. TypeScript strict. Express (current major), Zod, `@grpc/grpc-js` with generated types, Kafka client per the P4 spike (S2), database layer per spike S3, `ioredis`, OpenTelemetry SDK, `pino`, Vitest, Testcontainers, Playwright. Before adding any dependency: check it is maintained (recent releases), pin an exact version for anything with native code, and record it in `docs/migration/dependencies.md` with the reason. No dependency that is not needed.

## 6. Change classification

- **Category A:** invisible to clients and other services; no change to contracts, auth rules, business outcomes or happy-path behaviour; may improve failure-path robustness. Allowed, but logged in `docs/migration/category-a-log.md`, usually in P9.
- **Category B:** changes a contract, authorization rule, business outcome or documented behaviour (including stricter validation than the original and any security behaviour change). **Forbidden until approved.** Log in `docs/migration/category-b-decisions.md` with: what, why, impact on API/events/data/frontend, options, recommendation.
- When unsure which category applies, treat it as B.

## 7. Code standards

TypeScript `strict`, `noUncheckedIndexedAccess`, no unjustified `any`. Layering per service: `transport` (HTTP, gRPC, Kafka handlers) → `domain` (rules) → `infra` (DB, Redis, clients). Validate environment at startup with Zod and fail fast. Structured JSON logging with redaction and trace correlation. Typed domain errors mapped to the same HTTP and gRPC codes the original produced. Every outbound call has a timeout or deadline. Consumers: process then commit, bounded concurrency, idempotent. Graceful shutdown in this order: Consul deregistration, stop accepting work, drain consumers and commit, flush producers, close DB and Redis, flush telemetry. Money is never a JavaScript float. Every migrated function carries a traceability comment: `// Go: <path>:<line> | Inventory: <ID>`.

## 8. Definition of “complete” for a service

All its inventory rows are `PARITY_PASSED`; unit, integration, contract and parity tests pass; the **swap test** passes in the mixed stack (Node container replaces the Go container, parity suite and frontend smoke test green); failure injection shows no lost or double-applied business effect; documentation for the service is written; the phase report links the evidence.

## 9. Stop-and-ask conditions

Stop and ask the human when: a decision in `decisions.md` is unanswered; a contract change appears necessary; a test cannot pass without weakening it; the Go behaviour is ambiguous; a spike fails; a required secret or account is missing; a phase has taken twice its expected effort; you are about to run a destructive command; or you find evidence that contradicts this plan or the README.

## 10. Phase roadmap

P0 audit and runtime baseline → P1 parity harness → P2 contracts freeze → P3 monorepo foundation → P4 risk spikes S1 to S5 → P5 shared packages → P6 infrastructure and Docker → P7 service swaps in order stock, cart, orders, payments, kitchen, notification, gateway (verify order against the audited dependency map) → P8 frontend integration → P9 observability and hardening → P10 full-Node verification → P11 documentation and release. Current phase is recorded in `MIGRATION_STATE.md`. Do not start a phase before its predecessor’s acceptance is recorded and the human has approved at gates.

---

### 16.4 `MIGRATION_STATE.md` template

```
# Migration state (update in every commit that changes status)
Current phase: P0
Last completed tag: none
Human gate pending: none
Decisions: D1 unanswered | D2 pending spike S2 | D3 pending spike S3 | D4 strangler | D5 fork+node/
Services:  stock NOT_STARTED | cart NOT_STARTED | orders NOT_STARTED | payments NOT_STARTED | kitchen NOT_STARTED | notification NOT_STARTED | gateway NOT_STARTED
Open blockers: none
Open UNKNOWNs: U1..U18 (see docs/audit/16-discrepancies.md)
Next action: begin P0 step S1
```

### 16.5 Phase kickoff prompts

**Generic template** (replace the bracketed parts):

> Read `node/AGENTS.md`, `docs/migration/PLAN.md`, `docs/migration/decisions.md` and `MIGRATION_STATE.md`. We are executing **\[PHASE ID and NAME\]** only. Objective, work, tests and acceptance criteria are in Section 7 of the plan \[and Section 8.x for the service\]. Before changing anything, write a short plan of the steps you will take and list any UNKNOWN or undecided item that blocks you; stop and ask if any exists. Execute step by step with tests and commits. At the end, produce `docs/migration/phase-reports/[phase].md` with evidence, run the acceptance checks, tag only if they pass, and stop. Do not begin the next phase.

**P0 prompt (use verbatim):**

> Read `node/AGENTS.md` and `docs/migration/PLAN.md`. We are executing **P0, audit and runtime baseline**, and you must not write any Node.js application code. Your job is to establish verified facts about the original Go application. Follow Section 5 of the plan: perform static audit steps S1 to S15 and runtime capture steps R1 to R8. Write each result to the file named in the plan under `node/docs/audit/` and `node/baseline/`. Every finding must cite `path:line` or a saved command output; use `UNKNOWN` where the evidence is missing. Resolve questions U1 to U18 from Section 3.4 and mark each README claim as confirmed or false in `16-discrepancies.md`, especially: Kafka payloads, keys, headers, group IDs, offset and commit behaviour, balancer; full proto messages; GORM models and exact column types; locking in stock; JWT claims, refresh and OTP handling; Google sandbox and admin assignment; payments webhook route, events, mock mode; the cancel and saga flow; the caller of `OrderService.UpdateOrder`; Consul registration and balancing; Dockerfile and compose behaviour. Build the feature inventory CSV and the typed dependency map, and propose the final service migration order from the dependency map. Do not copy any secret value from any file; if you encounter real-looking credentials, report their location only. Do not modify any file outside `node/`. When finished, stop and report; a separate reviewer session will try to falsify your audit.

**Reviewer prompt for the end of P0 (run in a fresh session):**

> You are an adversarial reviewer. Read `node/AGENTS.md`, then the audit in `node/docs/audit/`. Pick at least 25 findings spread across every audit file and verify each against the Go source and the runtime baseline. Report every finding that is uncited, wrong, or contradicted, every area of the Go code with no corresponding audit entry, and every inventory gap (routes, RPCs, producers, consumers, middleware, env vars). Do not fix the audit; produce `docs/audit/review-report.md`.

**P7 service-swap prompt (replace `<service>`):**

> Execute **P7 for `<service>`** only, following Section 8 of the plan for that service and the swap test in Section 7. Port against the frozen contracts, write tests first where the audit gives expected behaviour, keep traceability comments, reuse the Go consumer group IDs, and do not edit any other service. Finish by replacing the Go container with the Node container in the mixed stack and running the parity suite, the interop matrix for this service, the frontend smoke test and the failure-injection tests. Report evidence. Tag `p7-<service>-done` only if everything is green. Stop.

### 16.6 What I would tell you directly

The plan above gives the agent hard rails, but it cannot replace your review at the human gates. The three places where I expect real surprises are the audit (P0), the risk spikes (P4), and the gateway swap (P7), because the gateway is where Go’s validation, auth and error behaviour all surface. Spend your attention there. If you answer D1 to D5 and run P0 and P1 first, I am happy to review the audit output and refine the later phases with you before the expensive work begins.
