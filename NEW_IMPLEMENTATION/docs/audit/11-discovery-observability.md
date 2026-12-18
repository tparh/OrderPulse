# S11: Service Discovery & Observability Audit

## 1. Consul Discovery (`common/discovery/consul/consul.go:18-76`, `common/discovery/grpc.go:14-31`)
- **Registration (`consul.go:30-53`):**
  - Registers service with `ID: instanceID` (`<serviceName>-<rand>`), `Name: serviceName` (note: `payments` uses `"payment"` singular at `payments/main.go:29`), `Address: host`, `Port: port`.
  - **TTL Check:** `TTL: "5s"`, `Timeout: "1s"`, `DeregisterCriticalServiceAfter: "10s"` (`consul.go:45-51`). *(Discrepancy vs README: TTL is 5s, while heartbeat loop calls `UpdateTTL` every 1s.)*
- **Deregistration (`consul.go:55-58`):** `CheckDeregister(instanceID)` via `defer` in `main.go`.
- **Client Resolution (`common/discovery/grpc.go:14-31`):**
  - Does **NOT** use a custom gRPC resolver or round-robin balancer.
  - Calls `registry.Discover(ctx, serviceName)` (`Health().Service(serviceName, "", true, nil)`), picks `addrs[rand.Intn(len(addrs))]`, and dials `grpc.Dial` with `insecure.NewCredentials()` and `otelgrpc.NewClientHandler()`.

## 2. OpenTelemetry & Logging (`common/tracer.go:15-39`)
- **Exporter:** `otlptracehttp` (insecure) to `JAEGER_ADDR` (default `localhost:4318`).
- **Propagator:** W3C `propagation.TraceContext{}` (`traceparent`) (`common/tracer.go:36`).
- **gRPC Instrumentation:** Client uses `otelgrpc.NewClientHandler()` (`grpc.go:29`); servers do **not** attach `otelgrpc.NewServerHandler()` in `main.go` (`grpc.NewServer()`).
- **Kafka Instrumentation:** `InjectKafkaHeaders` / `ExtractKafkaHeaders` (`common/broker/kafka.go:208-218`); consumers start spans named `"Kafka - consume - <topic>"`.
- **Logging:** `orders`, `stock`, `kitchen` use `go.uber.org/zap` (`zap.NewProduction()`); `gateway`, `payments`, `cart`, `notification` use standard library `log`.
