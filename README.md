# OrderPulse

<p align="center">
  <strong>Event-Driven Microservices Order Management &amp; Commerce Platform</strong>
</p>

<p align="center">
  Built with <strong>Node.js 24</strong> · <strong>TypeScript</strong> · <strong>React 19</strong> · <strong>gRPC</strong> · <strong>Apache Kafka</strong> · <strong>PostgreSQL 15</strong> · <strong>Redis</strong> · <strong>Consul</strong> · <strong>OpenTelemetry / Jaeger</strong>
</p>

---

## About OrderPulse

**OrderPulse** is a full-stack distributed commerce platform designed like a real production system. Instead of cramming authentication, catalog, cart, orders, payments, kitchen prep, and email into one giant server, each responsibility runs as its own focused **microservice** with its own data store.

Customers can sign up with email OTP verification or Google Sign-In, browse a live menu, manage a Redis-backed shopping cart, place orders with real-time stock checks, pay through Razorpay (or local dev mock mode), track orders live from kitchen prep to `ready`, and cancel orders with automated compensation refunds. Admins get a dedicated operations console to manage inventory, inspect all orders, view analytics, and cancel orders.

---

## System Architecture

![OrderPulse System Architecture](docs-assets/architecture.png)

## Order & Payment Lifecycle

![OrderPulse Event-Driven Order & Payment Lifecycle](docs-assets/order-lifecycle.png)

---

## Key Features

- **Authentication & Role-Based Access**
  - Direct registration, 6-digit email OTP verification (Redis TTL `5m`, resend cooldown `60s`, max `3` attempts), password login (`bcrypt` cost 10), HS256 JWT access & refresh tokens with automatic frontend refresh on `401`, Google OAuth2 (plus guarded local Dev Sandbox), and `customer` / `admin` RBAC.
- **Live Storefront & Shopping Cart**
  - React 19 + Tailwind CSS storefront backed by real-time inventory in `stock` and a per-customer Redis cart (`24h` TTL).
- **Event-Driven Order Fulfillment**
  - Synchronous stock verification over gRPC (`orders → stock`), asynchronous payment link creation, raw-body HMAC-SHA256 Razorpay webhooks with idempotent replay protection (`processed_events`), atomic conditional stock decrements (`CHECK (quantity >= 0)`), and automated kitchen preparation (`paid → ready`).
- **Cancellation & Compensation Saga**
  - Cancelling an order publishes `order.cancelled` across Kafka to refund payment (`order.refunded`), abort kitchen prep, and restore inventory — protected by an **atomic monotonic order state guard** in PostgreSQL so delayed or out-of-order events can never overwrite terminal states (`cancelled`, `refunded`, `ready`).
- **Observability & Service Discovery**
  - Consul registration (`5s` TTL, `1s` heartbeat, `10s` critical auto-deregister), custom client-side gRPC `round_robin` discovery, structured JSON logging (`pino`) with automatic secret/OTP redaction, and W3C `traceparent` distributed tracing exported to Jaeger across **all 7 backend services**.

---

## Services & Ports

| Service | Port(s) | Data Store | Responsibility |
| --- | --- | --- | --- |
| **frontend** | `:5173` (Nginx) | — | React 19 storefront, cart, checkout, tracking, admin console |
| **gateway** | `:8080` (HTTP) | PostgreSQL `gateway` (`:5435`), Redis | Single REST API edge, auth, OTP, OAuth2, RBAC, rate limiter (`5 req/s`, burst `10`) |
| **orders** | `:2000` (gRPC) | PostgreSQL `orders` (`:5433`) | Order creation, Saga state transitions, monotonic terminal-state guard |
| **payments** | `:2001` (gRPC), `:8081` (HTTP) | PostgreSQL `payments` (`:5434`) | Razorpay payment links, `/webhook`, `/verify-payment`, refunds |
| **stock** | `:2002` (gRPC) | PostgreSQL `stock` (`:5436`) | Inventory CRUD, stock checks, atomic conditional decrements |
| **kitchen** | `:2003` (gRPC) | — | Consumes `order.paid`, cooks order (`5s`), marks `ready` via gRPC |
| **cart** | `:2005` (gRPC) | Redis (`:6379`) | Per-customer shopping cart (`24h` TTL) |
| **notification** | Consul health | — | SMTP email delivery (or redacted dev-stub logging) for OTP, welcome, and order events |

**Supporting Infrastructure:** Apache Kafka KRaft (`:9092`), Kafka UI (`:8085`), HashiCorp Consul (`:8500`), Redis (`:6379`), Jaeger UI (`:16686`, OTLP HTTP `:4318`), 4× PostgreSQL 15 (`:5433–:5436`).

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Backend Runtime** | Node.js 24 LTS, TypeScript (`strict`, `noUncheckedIndexedAccess`), npm workspaces |
| **HTTP & Auth** | Express 5, Zod, `bcrypt` (cost 10), `jose` (HS256 JWT) |
| **IPC & Events** | `@grpc/grpc-js` (`package api`), Apache Kafka (KRaft) via `@confluentinc/kafka-javascript` |
| **Data & Cache** | PostgreSQL 15 (`drizzle-orm` + `pg`), Redis (`ioredis`) |
| **Observability** | OpenTelemetry SDK (`@opentelemetry/sdk-node`, OTLP HTTP), Jaeger, `pino` |
| **Service Discovery** | HashiCorp Consul (`5s` TTL / `1s` heartbeat, custom `consul:///` gRPC resolver) |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS, TanStack Query v5, Zustand, React Hook Form, Zod, Nginx |
| **Testing & Containers** | Vitest, Testcontainers (PostgreSQL & Redis), Docker Compose (`node:24-slim`, non-root `USER node`) |

---

## Quick Start

### 1. Copy the environment template
```powershell
Copy-Item OrderPulse\infra\.env.example OrderPulse\infra\.env
```

For local testing without Google or Razorpay accounts, set these two lines in `OrderPulse\infra\.env`:
```env
ENABLE_DEV_SANDBOX=true
ENABLE_PAYMENT_MOCK=true
```
*(Both default to `false` and **refuse to start** if enabled when `NODE_ENV=production`.)*

### 2. Start everything with Docker Compose
```powershell
docker compose -f OrderPulse/infra/compose.node.yml up -d --build
```

### 3. Open OrderPulse
- **Web App:** http://localhost:5173
- **API Gateway:** http://localhost:8080
- **Consul UI:** http://localhost:8500
- **Kafka UI:** http://localhost:8085
- **Jaeger Tracing UI:** http://localhost:16686

Click **Continue with Google** on http://localhost:5173/login (with `ENABLE_DEV_SANDBOX=true`) to jump right in as **Alex Mercer (Customer)** or **Operations Lead (Admin)**.

### 4. Stop cleanly
```powershell
docker compose -f OrderPulse/infra/compose.node.yml down
```

---

## Running Tests

From `OrderPulse/`:
```powershell
npm install
npm run build            # TypeScript build (9 shared packages + 7 services)
npm run lint             # ESLint across the workspace
npm test                 # Vitest unit tests (21 files, 53 tests)
npm run test:integration # Testcontainers PostgreSQL & Redis integration tests
```

---

## Security Highlights

- Passwords hashed with `bcrypt` (cost 10); HS256 JWTs with separate `access`/`refresh` token types.
- Dev Sandbox login & mock payment mode default to **off** and crash on startup if enabled with `NODE_ENV=production`.
- Razorpay webhook HMAC-SHA256 verified over **raw request bytes** using constant-time `timingSafeEqual`, plus replay deduplication in `processed_events`.
- Structured `pino` logs redact passwords, JWTs, OTPs, cookies, authorization headers, and secrets automatically.
- Runtime Docker images run as non-root `USER node`; only `.env.example` placeholder files are committed.

---

## Repository Structure

```text
.
├── README.md                  # Project overview & quick start
├── docs-assets/               # Architecture & lifecycle diagrams
└── OrderPulse/
    ├── contracts/             # oms.proto, Zod event schemas, OpenAPI, SQL schemas
    ├── packages/              # 9 shared infrastructure packages (auth, config, discovery, grpc-kit, logger, messaging, telemetry, contracts-ts, testkit)
    ├── services/              # 7 microservices (gateway, orders, payments, stock, kitchen, cart, notification)
    ├── frontend/              # React 19 + TypeScript + Vite web app (Nginx)
    ├── infra/                 # compose.node.yml, compose.infra.yml, Dockerfile.service, .env.example
    └── tools/                 # Automated end-to-end verification harness
```
