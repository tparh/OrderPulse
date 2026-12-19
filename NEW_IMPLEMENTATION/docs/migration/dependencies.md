# Dependencies Log

| Package | Version | Where Used | Native Addon? | Reason |
| --- | --- | --- | --- | --- |
| `@grpc/grpc-js` | `^1.12.6` | `tools/golden-master` | No (pure JS) | gRPC client calls in parity harness |
| `@grpc/proto-loader` | `^0.7.13` | `tools/golden-master` | No (pure JS) | Dynamic loading of `oms.proto` for Go↔Node parity |
| `zod` | `^3.24.2` | `contracts` | No (pure JS) | Runtime schema validation of frozen Kafka event & HTTP contracts |
| `typescript` | `^5.9.3` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | TypeScript compiler (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) |
| `@types/node` | `^24.11.1` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | Node.js 24 LTS type definitions |
| `vitest` | `^5.1.2` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | Unit & integration test runner |
| `eslint` | `^10.17.0` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | Static linting across monorepo workspaces |
| `@eslint/js` | `^10.0.1` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | ESLint core JS recommended rules |
| `typescript-eslint` | `^8.76.0` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | TypeScript ESLint rules & parser |
| `prettier` | `^3.10.3` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | Consistent code formatting |
| `eslint-config-prettier` | `^10.2.0` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | Disables ESLint formatting rules that conflict with Prettier |
| `pino` | `^10.4.0` | `packages/logger` | No (pure JS) | Structured JSON logging with secret redaction |
| `@opentelemetry/api` | `^1.10.0` | `packages/logger`, `packages/telemetry` | No (pure JS) | OpenTelemetry tracing API & active span correlation |
| `@opentelemetry/core` | `^3.2.0` | `packages/telemetry` | No (pure JS) | W3C `TraceContext` propagator |
| `@opentelemetry/sdk-node` | `^0.303.0` | `packages/telemetry` | No (pure JS) | OpenTelemetry NodeSDK bootstrap |
| `@opentelemetry/exporter-trace-otlp-http` | `^0.303.0` | `packages/telemetry` | No (pure JS) | OTLP HTTP trace exporter to Jaeger `:4318` |
| `jose` | `^6.3.1` | `packages/auth` | No (pure JS) | HS256 JWT signing & verification compatible with Go |
| `bcrypt` | `6.0.0` (exact) | `packages/auth` | **Yes** (native C++) | Async cost-10 bcrypt hashing/verification compatible with Go `$2a$10$` |
| `@types/bcrypt` | `^5.0.2` | `packages/auth` (dev) | No (types) | TypeScript definitions for `bcrypt` |
| `@confluentinc/kafka-javascript` | `1.11.1` (exact) | `packages/messaging` | **Yes** (`librdkafka`) | Kafka producer/consumer/admin (Decision D2; requires `node:24-slim` in Docker) |
| `testcontainers` | `^12.2.3` | `packages/testkit` | No (pure JS) | Ephemeral Docker containers for integration tests |
| `express` | `^5.1.0` | `services/payments` | No (pure JS) | HTTP server for `/webhook` (raw body) and `/verify-payment` (verified in Spike S4) |
| `@types/express` | `^5.0.0` | `services/payments` (dev) | No (types) | TypeScript definitions for Express 5 |
| `nodemailer` | `^10.6.8` | `services/notification` | No (pure JS) | Gmail/SMTP STARTTLS email delivery with log-fallback mode (upgraded from 6.x to clear advisories) |
| `@types/nodemailer` | `^7.0.0` | `services/notification` (dev) | No (types) | TypeScript definitions for Nodemailer |
