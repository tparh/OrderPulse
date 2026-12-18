# S2: Service Entry Points (`main.go`)

| Service | Consul Name | Listen Port(s) | Signal Handling | Healthcheck Loop | Outbound gRPC Clients | Kafka Consumer Group & Topics | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `gateway` | `gateway` | HTTP `:8080` (`HTTP_ADDR`) | `SIGINT`, `SIGTERM` → `srv.Shutdown(5s)` | Yes (1s) | `cart`, `orders`, `stock` (via `ordersGateway`) | Producer only; calls `broker.EnsureTopics` for 9 topics | `gateway/main.go:25-149` |
| `orders` | `orders` | gRPC `localhost:2000` (`GRPC_ADDR`) | `SIGINT`, `SIGTERM` → `grpcServer.GracefulStop()` | Yes (1s) | `stock` (via `gateway.NewGateway`) | `orders-service-group`: `order.paid`, `order.cancelled`, `order.failed`, `order.stock_failed`, `order.refunded` | `orders/main.go:23-117` |
| `payments` | `payment` *(singular!)* | gRPC `localhost:2001` (`GRPC_ADDRESS`), HTTP `localhost:8081` (`HTTP_ADDR`) | `SIGINT`, `SIGTERM` → `GracefulStop` + `srv.Shutdown(5s)` | Yes (1s) | `orders` (via `gateway.NewGateway`) | `payments-service-group`: `order.created`, `order.cancelled`, `order.failed`, `order.stock_failed` | `payments/main.go:29-155` |
| `stock` | `stock` | gRPC `localhost:2002` (`GRPC_ADDR`) | `SIGINT`, `SIGTERM` → `grpcServer.GracefulStop()` | Yes (1s) | `orders` (via `gateway.New`) | `stock-service-group`: `order.paid`, `order.cancelled`, `order.failed` | `stock/main.go:23-111` |
| `kitchen` | `kitchen` | gRPC `localhost:2003` (`GRPC_ADDR`) | `SIGINT`, `SIGTERM` → `grpcServer.GracefulStop()` | Yes (1s) | `orders` (via `gateway.New`) | `kitchen-service-group`: `order.paid`, `order.cancelled`, `order.failed` | `kitchen/main.go:23-104` |
| `cart` | `cart` | gRPC `localhost:2005` (`GRPC_ADDR`) | None (`grpcServer.Serve` blocks) | Yes (1s) | None | None | `cart/main.go:17-67` |
| `notification` | `notification` | None (advertises `localhost:2006`) | None (`select {}` blocks) | **None** | None | See `notification/kafka_consumer.go` (S5) | `notification/main.go:15-69` |

## Key Discrepancies Found in S2
1. **Kitchen port:** README claimed port 2004 and listed 2003 as unused; `kitchen/main.go:24` actually defaults to `localhost:2003`.
2. **Undocumented gRPC edges:** Both `stock` (`stock/main.go:91`) and `kitchen` (`kitchen/main.go:84`) instantiate an `orders` gRPC gateway, meaning `orders` is called by `gateway`, `payments`, `stock`, and `kitchen`.
3. **Payments HTTP & Consul name:** `payments` registers in Consul as `"payment"` (`payments/main.go:29`) and runs a Gin HTTP server on `:8081` (`payments/main.go:33, 108-124`) alongside an empty gRPC server on `:2001` (`payments/main.go:126-139`).
4. **Notification Consul heartbeat:** `notification/main.go` registers in Consul (`notification/main.go:42`) but never starts a 1s `HealthCheck` goroutine.
5. **Startup order in Go:** Every service registers in Consul *before* starting its HTTP/gRPC server or Kafka consumer (`gateway/main.go:56-120`, `orders/main.go:49-108`, `stock/main.go:50-102`, `kitchen/main.go:49-95`, `payments/main.go:63-139`, `cart/main.go:38-64`). Note that `PLAN.md` Section 6.3 intentionally improves this in Node by registering in Consul last.
