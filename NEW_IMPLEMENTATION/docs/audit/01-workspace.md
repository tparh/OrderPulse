# S1: Workspace Audit

## 1. Go Workspace (`go.work`)
- **File:** `ORIGINAL_PROJECT/Order-Management-service---go-Microservices/go.work:1-12`
- **Go version:** `go 1.26.0` (`go.work:1`) — *Discrepancy vs README [R] which claimed Go 1.20+.*
- **Modules in workspace (`go.work:3-12`):**
  1. `./cart`
  2. `./common`
  3. `./gateway`
  4. `./kitchen`
  5. `./notification`
  6. `./orders`
  7. `./payments`
  8. `./stock`

## 2. Module Inventory (`go.mod`)
| Module | Go Module Path | Go Version | Key Direct Dependencies | Source |
| --- | --- | --- | --- | --- |
| `common` | `github.com/jaydeepjr28/commons` | `1.26.0` | `jwt/v5 v5.3.1`, `consul/api v1.26.1`, `kafka-go v0.4.51`, `otel v1.44.0`, `grpc v1.83.0`, `protobuf v1.36.11` | `common/go.mod:1-13` |
| `cart` | `github.com/jaydeepjr28/omsv2-cart` | `1.26.0` | `commons`, `godotenv v1.5.1`, `go-redis/v9 v9.23.0`, `grpc v1.83.0` | `cart/go.mod:1-12` |
| `gateway` | `github.com/jaydeepjr28/omsv2-gateway` | `1.26.0` | `gin v1.10.1`, `godotenv v1.5.1`, `otel v1.44.0`, `grpc v1.83.0`, `lib/pq v1.12.3`, `go-redis/v9 v9.23.0` | `gateway/go.mod:1-15` |
| `kitchen` | `github.com/jaydeepjr28/omsv2-kitchen` | `1.26.0` | `godotenv v1.5.1`, `kafka-go v0.4.51`, `otel v1.44.0`, `zap v1.27.0`, `grpc v1.83.0` | `kitchen/go.mod:1-11` |
| `notification` | `github.com/jaydeepjr28/omsv2-notification` | `1.26.0` | `commons`, `godotenv v1.5.1`, `kafka-go v0.4.51` | `notification/go.mod:1-11` |
| `orders` | `github.com/jaydeepjr28/omsv2-orders` | `1.26.0` | `godotenv v1.5.1`, `lib/pq v1.12.3`, `kafka-go v0.4.51`, `otel v1.44.0`, `zap v1.27.0`, `grpc v1.83.0` | `orders/go.mod:1-13` |
| `payments` | `github.com/jaydeepjr28/omsv2-payments` | `1.26.0` | `gin v1.10.1`, `godotenv v1.5.1`, `lib/pq v1.12.3`, `kafka-go v0.4.51`, `otel v1.44.0`, `grpc v1.83.0` | `payments/go.mod:1-13` |
| `stock` | `github.com/jaydeepjr28/omsv2-stock` | `1.26.0` | `godotenv v1.5.1`, `lib/pq v1.12.3`, `kafka-go v0.4.51`, `otel v1.44.0`, `zap v1.27.0`, `grpc v1.83.0` | `stock/go.mod:1-13` |

## 3. Notable Findings from S1
- **No GORM:** Contrary to the README claim (`[R]`), none of the services import GORM (`gorm.io/gorm`). All PostgreSQL services (`gateway`, `orders`, `payments`, `stock`) use `github.com/lib/pq v1.12.3` (`database/sql`).
- **`gateway` uses Redis:** `gateway/go.mod:14` imports `github.com/redis/go-redis/v9` (in addition to `cart`).
- **`payments` uses Gin:** `payments/go.mod:6` imports `github.com/gin-gonic/gin`, confirming `payments` runs an HTTP server (webhook endpoint).
- **Pre-existing artifacts in Go tree:** `payments/.env.bak` exists in `ORIGINAL_PROJECT/Order-Management-service---go-Microservices/payments/.env.bak` (not read, per secret-handling rules).
