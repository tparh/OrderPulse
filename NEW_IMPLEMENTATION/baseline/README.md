# Runtime Baseline (R1–R8) — Captured

## Status
**COMPLETE** on 2026-12-18 against the untouched Go stack (`ORIGINAL_PROJECT/Order-Management-service---go-Microservices`).

## Notes on Execution (R1)
- `ORIGINAL_PROJECT/.../Dockerfile` specifies `golang:1.25-alpine`, which fails to build `go 1.26.0` (`go.work:1`). To run the untouched Go source in Docker without editing `ORIGINAL_PROJECT/`, `Dockerfile.go126` and `compose.r1-override.yml` were used inside `NEW_IMPLEMENTATION/baseline/` (also supplying `REDIS_ADDR`, `PAYMENTS_HTTP_ADDR`, `HTTP_ADDR`, and placeholder `JWT_SECRET_KEY`/`RAZORPAY_*` values).
- All 17 containers (`gateway`, `orders`, `payments`, `stock`, `kitchen`, `cart`, `notification`, `frontend`, `jaeger`, `consul`, `kafka`, `kafka-ui`, `redis`, and 4 `postgres` instances) started and reached `running`.

## Captured Artifacts
| Step | Artifact |
| --- | --- |
| **R1** | `compose.r1-override.yml`, `Dockerfile.go126` |
| **R2** | `schema/gateway.sql`, `schema/orders.sql`, `schema/payments.sql`, `schema/stock.sql` |
| **R3** | `kafka/topics-describe.txt`, `kafka/consumer-groups.txt`, `kafka/sample-messages.txt` |
| **R4** | `consul.json` |
| **R5** | `redis/cart-snapshot.json` |
| **R6** | `recordings/lifecycle.json` (16 HTTP exchanges: OTP → login → inventory → cart → order → verify-payment → ready → cancel → admin) |
| **R7** | `trace.json` (Jaeger API export for `gateway`) |
| **R8** | `mail/notification-logs.txt` (SMTP dev-stub terminal output for OTP & welcome emails) |
