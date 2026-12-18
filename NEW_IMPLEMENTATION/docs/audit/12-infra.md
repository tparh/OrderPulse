# S12: Infrastructure & Docker Audit

- **Dockerfile (`Dockerfile:1-42`):**
  - Single multi-stage root Dockerfile with `ARG SERVICE` (`:6`).
  - Builder stage uses `golang:1.25-alpine` (`:1`), even though `go.work:1` specifies `go 1.26.0` (potential build mismatch if Go 1.26 features are used, or `GOTOOLCHAIN` downloads 1.26).
  - Final stage uses `alpine:latest` with `ca-certificates` and `tzdata` (`:33-42`).
- **Compose Files:**
  - `docker-compose.dev.yml` (`:1-225`): Full stack — `jaeger`, `consul` (`agent -dev`), `kafka` (`apache/kafka:latest` KRaft, 3 partitions), `kafka-ui` (`:8085`), 4x `postgres:15-alpine` (`gateway-postgres:5435`, `orders-postgres:5433`, `payments-postgres:5434`, `stock-postgres:5436`), `redis:alpine` (`:6379`), all 7 Go services, and `frontend` (`:5173:80`).
  - `docker-compose.yml` (`:1-65`): Infra-only compose (missing `stock-postgres` and `kafka-ui`, maps `gateway-postgres` to `5432:5432`).
- **Known Compose Wiring Gaps in `docker-compose.dev.yml`:**
  - `gateway` does not set `PAYMENTS_HTTP_ADDR` (defaults to `http://localhost:8081` at `gateway/http_handler.go:994`), and `payments` does not set `HTTP_ADDR=:8081` (defaults to `localhost:8081` at `payments/main.go:33`), so `verify-payment` proxy from `gateway` → `payments` inside Docker fails unless overridden.
  - `gateway` does not set `REDIS_ADDR` in `docker-compose.dev.yml:95-102` (defaults to `localhost:6379` at `gateway/main.go:32`), so OTP registration and OAuth state in Redis inside Docker fail unless `REDIS_ADDR=redis:6379` is set.
