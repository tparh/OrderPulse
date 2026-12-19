# P7 notification service — complete

## Delivered

- Implemented `NEW_IMPLEMENTATION/services/notification`:
  - Zod-validated config (`ADVERTISED_ADDR=localhost:2006`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SENDER_NAME=STRATUM`, `FRONTEND_URL=http://localhost:5173`).
  - Email templates matching Go `notification/kafka_consumer.go:67-132` verbatim subjects and copy, with HTML escaping on dynamic fields.
  - `SmtpEmailSender` using `nodemailer@^10.6.8` (upgraded from `6.10.1` after `npm audit` flagged advisories; zero new vulnerabilities and zero runtime sub-dependencies), supporting STARTTLS on `:587` and redacted Dev Sandbox fallback logging when SMTP credentials are empty.
  - `NotificationDomainService` handling:
    - `user.otp_requested`: sends exact OTP in email body while redacting OTP in all logs (`otpRedacted: true`, `body: "[REDACTED]"`), per `AGENTS.md` security rules.
    - `user.registered`: supports `{ email, name }`, `AuthResponse` `{ CustomerID }`, lowercase `{ customerID }`, and default `customer@stratum.com` fallback.
    - `order.created`: logs receipt without sending email (matching Go `notification/kafka_consumer.go:137-138`).
  - Kafka consumer on `notification-service-group` for `order.created`, `user.registered`, and `user.otp_requested` with W3C trace propagation.
  - Consul registration under `notification` with 1s TTL heartbeat loop (Category A improvement over Go, which registered without heartbeating).
- Added unit tests in `services/notification/test/notification.test.ts`.
- Recorded `nodemailer@^10.6.8` and `@types/nodemailer@^7.0.0` in `docs/migration/dependencies.md`.

## Evidence

- `npm install` — passed (0 new vulnerabilities; baseline remains 3 pre-existing advisories in `drizzle-orm`, `tar`, and `zod`).
- `npm run build` — passed.
- `npm run lint` — passed.
- `npm test` — passed: 20 files, 45 tests.
- Mixed stack: replaced `notification-go` with healthy `notification-node` alongside `stock-node`, `cart-node`, `orders-node`, `payments-node`, `kitchen-node`, and `gateway-go`.
- Consul health check: one passing `notification` instance (`notification-319f29ef`).
- Kafka logs: assigned all 9 partitions on `notification-service-group`; verified OTP redaction (`otpRedacted: true`, `body: "[REDACTED]"`), Welcome Email dispatch, and `order.created` receipt with W3C `traceId`/`spanId`.
- Golden-master parity (`REDIS_CONTAINER=infra-redis-1`):
  - Three consecutive pre-`SIGKILL` runs: 24/24 checks, 0 diffs each.
  - Forced `SIGKILL` + restart + Kafka rebalance + 4th run: 24/24 checks, 0 diffs.

## Notes

- To avoid the GitHub CDN `node-pre-gyp` timeout hit during `kitchen-node`, the local verification image layered `services/notification` and zero-dep `node_modules/nodemailer` onto the verified `infra-payments-node:latest` (`node:24-slim`) base image without modifying `infra/Dockerfile.service`. Re-run a clean `Dockerfile.service` build once GitHub CDN connectivity is healthy.
- No frontend source or frontend integration work was performed; that remains P8.

## Next step

Human review gate, then P7 `gateway` (final P7 service, 24 REST routes).
