# Category A Engineering Improvements Log

Invisible to clients and other services: no changes to HTTP/gRPC/Kafka/DB contracts, auth rules, or happy-path business outcomes.

| ID | Area | Change | Status |
| --- | --- | --- | --- |
| A1 | Monorepo / TS | Strict TypeScript (`strict`, `noUncheckedIndexedAccess`) across all packages & services | Done (P3) |
| A2 | Config | Central Zod-validated fail-fast env loader (`@stratum/config`) | Done (P5) |
| A3 | Logging | Structured JSON logging via `pino` with automatic secret/OTP/JWT/password redaction (`@stratum/logger`) | Done (P5) |
| A4 | Shutdown | Graceful shutdown order (Consul deregister → stop server/consumers → flush producers → close DB/Redis → flush telemetry) | Done (P7) |
| A5 | gRPC | Explicit 5s deadlines on outbound gRPC calls (`@stratum/grpc-kit`) | Done (P5/P7) |
| A6 | Messaging | Consumer idempotency (`processed_events` in `payments`), bounded retries (`x-retry-count`), and `dlq.main` | Done (P5/P7) |
| A7 | Discovery | Consul 1s TTL heartbeat loop added to `notification` (omitted in Go); unit tests for registration, TTL, error callback, and deregistration (`@stratum/discovery`) | Done (P7/P9) |
| A8 | Tracing | W3C `traceparent` HTTP middleware in `gateway`, outbound gRPC metadata injection (`gateway` → `orders`/`stock`/`cart`, `orders` → `stock`), and gRPC server extraction/spans (`orders`, `stock`, `cart`) — bringing **all 7/7 Node services** into Jaeger with connected cross-service traces | Done (P9) |
| A9 | Docker | Multi-stage `node:24-slim` runtime running as non-root `USER node` | Done (P6) |
| A10 | Packaging | Removed duplicate `"dependencies"` key in `services/cart/package.json` | Done (P9) |
| A11 | Security | HTML escaping on `notification` email templates; `nodemailer` upgraded to `10.6.8`; live log-scraping check across all 7 containers confirmed 0 leaked JWTs/secrets/OTPs | Done (P7/P9) |
| A12 | Dependencies (deferred) | `npm audit --audit-level=high` reports 3 high-severity findings: `drizzle-orm <0.45.2` (breaking upgrade to `0.45.4`), `zod <4.6.6` (major breaking upgrade from 3.x to 4.x), and `tar <=8.0.1` (transitive build-time dep). Deferred for controlled major-version bump after P10 / when GitHub CDN recovers. | Logged (P9) |
| A13 | Docker Healthcheck (noted) | `infra/Dockerfile.service` uses placeholder `CMD node -e "process.exit(0)"`; container health checks are backed by Consul TTL checks (`5s` TTL / `1s` heartbeat). Can tighten in P10/P11 with TCP/HTTP probes. | Logged (P9) |
