# S5: Kafka Audit

## 1. Broker & Client Configuration (`common/broker/kafka.go`)
- **Library:** `github.com/segmentio/kafka-go v0.4.51` (`common/go.mod:8`)
- **Producer (`common/broker/kafka.go:28-36`):**
  - `Balancer: &kafka.LeastBytes{}` (Note: NOT hash-based on key, even though keys like `order.ID` or `email` are passed!)
  - `BatchTimeout: 10 * time.Millisecond`
  - `RequiredAcks: kafka.RequireOne` (acks=1)
  - Trace context injected via `InjectKafkaHeaders(ctx)` (`otel.GetTextMapPropagator().Inject`, W3C `traceparent`/`tracestate`) (`common/broker/kafka.go:39-49, 208-212`).
- **Consumer (`common/broker/kafka.go:72-99`):**
  - `StartOffset: kafka.FirstOffset` (earliest)
  - `CommitInterval: time.Second`
  - `MinBytes: 1`, `MaxBytes: 10e6`
  - All 5 consumers use `r.FetchMessage(ctx)` followed by explicit `r.CommitMessages(ctx, msg)` after processing.
- **Topic Provisioning (`gateway/main.go:83-93`, `common/broker/kafka.go:102-133`):**
  - `EnsureTopics` creates 9 topics with `NumPartitions: 3`, `ReplicationFactor: 1`:
    `user.otp_requested`, `user.registered`, `order.created`, `order.paid`, `order.failed`, `order.cancelled`, `order.refunded`, `order.stock_failed`, `dlq.main`.
- **Retry & DLQ (`common/broker/kafka.go:15-19, 136-174`):**
  - Header: `x-retry-count`
  - `MaxRetryCount = 3`
  - Linear backoff: `time.Sleep(time.Duration(retryCount) * time.Second)`
  - On `retryCount >= 3`, publishes to `dlq.main` with original key, value, and headers.

## 2. Topics, Producers, Consumers & Payloads
| Topic | Key | Payload Type | Producers | Consumers (Group ID) |
| --- | --- | --- | --- | --- |
| `user.otp_requested` | `email` | `UserOTPRequestedPayload` JSON (`email`, `name`, `otp`, `expiresInSeconds`, `requestedAt`) | `gateway` | `notification` (`notification-service-group`) |
| `user.registered` | `email` | `UserRegisteredPayload` JSON or `pb.AuthResponse` JSON | `gateway` | `notification` (`notification-service-group`) |
| `order.created` | `order.ID` | `pb.Order` JSON | `orders` (`grpc_handler.go:60`) | `payments` (`payments-service-group`), `notification` (`notification-service-group`) |
| `order.paid` | `order.ID` | `pb.Order` JSON | `payments` (`http_handler.go:220`) | `orders` (`orders-service-group`), `stock` (`stock-service-group`), `kitchen` (`kitchen-service-group`) |
| `order.cancelled` | `order.ID` | `pb.Order` JSON | `gateway` (`http_handler.go:1257, 1291`) | `orders`, `payments`, `stock`, `kitchen` |
| `order.failed` | `order.ID` | `pb.Order` JSON | `payments` (after 3 retries), `stock` (decrement fail) | `orders`, `payments`, `stock`, `kitchen` |
| `order.stock_failed` | `order.ID` | `pb.Order` JSON | `stock` (`kafka_consumer.go:97`) | `orders`, `payments` |
| `order.refunded` | `order.ID` | `pb.Order` JSON | `payments` (`kafka_consumer.go:60`) | `orders` (`orders-service-group`) |
| `dlq.main` | original key | original value | `HandleKafkaRetry` (all retrying consumers) | None |
