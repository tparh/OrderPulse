# OrderPulse

OrderPulse is a distributed order management and commerce platform built as **7 Node.js/TypeScript microservices**, a **React 19 + TypeScript + Vite frontend**, and event-driven infrastructure (**Kafka, gRPC, Consul, Redis, PostgreSQL, Jaeger**).

> **Note:** The original Go microservices reference folder (`ORIGINAL_PROJECT/`) has been removed after completing the migration (`p10-verification-done`, 24/24 golden-master parity). Active application code currently lives in `NEW_IMPLEMENTATION/` (pending folder rename to `OrderPulse/` once open IDE handles on `packages/` and `services/` are closed).

---

## Architecture & Services

| Service | Protocol / Port | Storage | Responsibilities |
| --- | --- | --- | --- |
| **frontend** | HTTP `:5173` (Nginx) | — | React 19 storefront, cart, checkout, order tracking, admin console |
| **gateway** | HTTP `:8080` | PostgreSQL `gateway` (`:5435`), Redis | REST API edge, JWT auth & refresh, OTP registration, Google OAuth2 / Dev Sandbox, RBAC, rate limiting (5 req/s, burst 10) |
| **orders** | gRPC `:2000` | PostgreSQL `orders` (`:5433`) | Order creation & validation, Saga state transitions, atomic monotonic state guard (`Decision B2`) |
| **payments** | gRPC `:2001`, HTTP `:8081` | PostgreSQL `payments` (`:5434`) | Razorpay payment links, HMAC-SHA256 webhooks (`/webhook`), replay dedupe (`processed_events`), refunds, D1-gated mock mode |
| **stock** | gRPC `:2002` | PostgreSQL `stock` (`:5436`) | Inventory CRUD, stock checks, atomic conditional decrements (`quantity >= $1`), cancel compensation |
| **kitchen** | gRPC `:2003` | — | Consumes `order.paid`, cooks order (5s), updates order status to `ready` via gRPC |
| **cart** | gRPC `:2005` | Redis (`:6379`) | Server-side shopping cart with 24h TTL |
| **notification** | Consul health | — | Consumes `user.otp_requested`, `user.registered`, `order.created`; SMTP email or redacted dev-stub logging |

### Infrastructure
- **Apache Kafka (KRaft):** `:9092` (Kafka UI at `:8085`) — topics: `order.created`, `order.paid`, `order.cancelled`, `order.failed`, `order.stock_failed`, `order.refunded`, `user.otp_requested`, `user.registered`, `dlq.main`
- **HashiCorp Consul:** `:8500` — service discovery & `5s` TTL checks (`1s` heartbeat, `10s` critical deregister)
- **Redis:** `:6379` — cart storage, OTP registration sessions/cooldowns, OAuth state
- **PostgreSQL 15 (×4):** database-per-service (`orders`, `payments`, `gateway`, `stock`)
- **Jaeger (OTLP HTTP):** UI `:16686`, collector `:4318` — W3C `traceparent` tracing across all 7 Node services

---

## Tech Stack

- **Runtime & Language:** Node.js 24 LTS, TypeScript (`strict`, `noUncheckedIndexedAccess`), npm workspaces
- **HTTP / API:** Express 5, Zod, `bcrypt` (cost 10), HS256 JWT (`jose`)
- **Service-to-Service:** `@grpc/grpc-js` (`package api;` from `contracts/proto/oms.proto`), custom Consul `round_robin` resolver
- **Messaging:** `@confluentinc/kafka-javascript` (librdkafka) on `node:24-slim`
- **Databases & Cache:** PostgreSQL 15 (`drizzle-orm` + `pg`), Redis (`ioredis`)
- **Observability:** OpenTelemetry (`@opentelemetry/sdk-node`, OTLP HTTP to Jaeger), `pino` structured JSON logging with secret/OTP redaction
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, TanStack Query v5, Zustand, React Hook Form, Zod, Nginx
- **Testing:** Vitest, Testcontainers (PostgreSQL / Redis), golden-master parity harness (`tools/golden-master/src/parity.mjs`)

---

## Quick Start (Docker Compose)

### Prerequisites
- Docker Desktop (with ~8 GB RAM allocated)
- Node.js `>=24.11.1 <25` (for local builds and tests)

### 1. Configure Environment
Copy the example environment file and replace placeholders as needed:

```powershell
Copy-Item NEW_IMPLEMENTATION\infra\.env.example NEW_IMPLEMENTATION\infra\.env
```

Key dev flags (guarded by **Decision D1** — both default to `false`, and both **refuse to start** when enabled with `NODE_ENV=production`):
- `ENABLE_DEV_SANDBOX=true` — enables Google Dev Sandbox login in `gateway` (no Google OAuth credentials needed)
- `ENABLE_PAYMENT_MOCK=true` — enables instant mock payment links and `/verify-payment` in `payments` (no Razorpay credentials needed)

### 2. Start the All-Node Stack

```powershell
docker compose -f NEW_IMPLEMENTATION/infra/compose.node.yml up -d --build
```

> **Note:** Fresh Docker builds of `Dockerfile.service` download `@confluentinc/kafka-javascript` prebuilt binaries from GitHub CDN during `npm ci`. If your network restricts GitHub CDN, ensure connectivity before running `--build`.

### 3. Open the App & Tools
- **OrderPulse Frontend:** http://localhost:5173
- **API Gateway:** http://localhost:8080
- **Payments Webhook / Verify (internal/test):** http://localhost:8081
- **Consul UI:** http://localhost:8500
- **Kafka UI:** http://localhost:8085
- **Jaeger Tracing UI:** http://localhost:16686

### 4. Sign In (Dev Sandbox Mode)
When `ENABLE_DEV_SANDBOX=true` in development:
1. Open http://localhost:5173/login and click **Continue with Google**.
2. Pick **Alex Mercer (Customer)** (`alex.google@stratum.com`) or **Operations Lead (Admin)** (`admin@stratum.com`).

### 5. Stop the Stack

```powershell
docker compose -f NEW_IMPLEMENTATION/infra/compose.node.yml down
```

*(Omit `-v` to keep database, Redis, and Kafka data intact.)*

---

## Local Development & Verification Commands

Run from `NEW_IMPLEMENTATION/`:

```powershell
npm install
npm run build            # TypeScript build across 9 shared packages + 7 services
npm run lint             # ESLint across workspace
npm test                 # Vitest unit tests (21 files, 53 tests)
npm run test:integration # Testcontainers PostgreSQL / Redis integration tests
```

Frontend dev server (from `NEW_IMPLEMENTATION/frontend/`):

```powershell
npm install
npm run dev              # Vite on :5173, proxies /api to http://localhost:8080
npm run build            # Production bundle
```

Golden-master parity suite (with stack running):

```powershell
$env:REDIS_CONTAINER = "infra-redis-1"
node NEW_IMPLEMENTATION\tools\golden-master\src\parity.mjs --mode compare
```

---

## Key Documentation
- Migration state: `NEW_IMPLEMENTATION/MIGRATION_STATE.md`
- Feature inventory: `NEW_IMPLEMENTATION/docs/audit/17-feature-inventory.csv`
- Phase reports: `NEW_IMPLEMENTATION/docs/migration/phase-reports/`
- Category A log: `NEW_IMPLEMENTATION/docs/migration/category-a-log.md`
- Category B decisions (incl. `B-FE-1` Nginx fix & `B2` monotonic order state guard): `NEW_IMPLEMENTATION/docs/migration/category-b-decisions.md`
