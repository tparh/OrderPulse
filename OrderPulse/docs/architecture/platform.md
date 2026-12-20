# OrderPulse Shared Platform Architecture

This document describes the 9 cross-cutting workspace packages under `OrderPulse/packages/`. Shared packages contain cross-cutting infrastructure only — never domain logic and never database access.

## Packages

| Package | Responsibility | Key Dependencies |
| --- | --- | --- |
| `@stratum/config` | Fail-fast Zod env validation (`loadConfig`), `BaseServiceEnvSchema`, production dev-flag safety guard (`assertDevFlagSafe`) | `zod` |
| `@stratum/logger` | Structured JSON logging (`createLogger`) with automatic redaction (`password`, `token`, `otp`, `secret`, `authorization`, `cookie`) and active OTel `traceId`/`spanId` mixin | `pino`, `@opentelemetry/api` |
| `@stratum/telemetry` | OTel `NodeSDK` bootstrap (`initTelemetry`), W3C `TraceContext` propagation (`injectTraceHeaders`, `extractTraceContext`) | `@opentelemetry/sdk-node`, `@opentelemetry/exporter-trace-otlp-http`, `@opentelemetry/core` |
| `@stratum/auth` | HS256 JWT (`signTokenPair`, `verifyToken` with `customer_id`, `role`, `token_type`) and async `bcrypt` cost-10 (`hashPassword`, `verifyPassword`) | `jose`, `bcrypt@6.0.0` (exact pin) |
| `@stratum/contracts-ts` | `oms.proto` loader (`loadOmsApiPackage`), TypeScript proto interfaces, `KAFKA_TOPICS`, and Zod event schemas | `@grpc/grpc-js`, `@grpc/proto-loader`, `zod` |
| `@stratum/discovery` | Consul HTTP registration (`5s` TTL, `1s` heartbeat, `10s` critical deregister), `discoverService`, and `consul:///` custom `grpc-js` resolver | `@grpc/grpc-js` |
| `@stratum/grpc-kit` | `startGrpcServer` (`tryShutdown`), `createConsulGrpcClient` (`round_robin`), `withDeadline`, `grpcStatusToHttpStatus` | `@grpc/grpc-js`, `@stratum/discovery` |
| `@stratum/messaging` | `ensureTopics`, `createProducer`, `createConsumer` (`enable.auto.commit=false`, `auto.offset.reset=earliest`, commit-after-process, `x-retry-count` backoff, `dlq.main`, W3C trace propagation) | `@confluentinc/kafka-javascript@1.11.1` (exact pin), `@stratum/telemetry` |
| `@stratum/testkit` | Testcontainers helpers (`startConsulContainer`) and `waitFor` polling utility | `testcontainers` |

## Standard Service Bootstrap & Shutdown Order

1. **Startup:** `loadConfig` → `createLogger` → `initTelemetry` → DB/Redis → `createProducer` → `startGrpcServer` / HTTP server → `createConsumer` → `registerService` (Consul last).
2. **Shutdown (`SIGTERM`/`SIGINT`):** `registration.deregister()` (Consul first) → `grpcServer.shutdown()` / `httpServer.close()` → `consumer.disconnect()` → `producer.disconnect()` → close DB/Redis → `telemetry.shutdown()`.
