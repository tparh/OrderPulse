# S4: gRPC Contract Audit (`common/api/oms.proto`)

- **Source:** `ORIGINAL_PROJECT/Order-Management-service---go-Microservices/common/api/oms.proto:1-165`
- **Syntax & Package:** `syntax = "proto3";`, `package api;` (`oms.proto:1, 5`).
- **Services Defined in `oms.proto`:**
  1. `OrderService` (`oms.proto:17-23`): `CreateOrder`, `GetOrder`, `GetCustomerOrders`, `UpdateOrder`
  2. `StockService` (`oms.proto:57-63`): `CheckIfItemIsInStock`, `GetItems`, `CreateItem`, `UpdateItem`
  3. `UserService` (`oms.proto:94-99`): `Register`, `Login`, `GetUser` *(Note: defined in proto, **not registered** by any gRPC server in `gateway` or elsewhere; `AuthResponse` and `RegisterRequest` structs are reused by `gateway/http_handler.go:146, 175` for HTTP JSON!)*
  4. `CartService` (`oms.proto:131-137`): `AddItem`, `RemoveItem`, `GetCart`, `ClearCart`

## Server Implementations & Status Codes
| Service | Server | RPC | Error Mapping | Source |
| --- | --- | --- | --- | --- |
| `OrderService` | `orders` | `CreateOrder` | `ErrNoItems`, `ErrNoStock` → `FailedPrecondition`; others passed raw | `orders/grpc_handler.go:43-76` |
| `OrderService` | `orders` | `GetOrder`, `GetCustomerOrders`, `UpdateOrder` | Delegates to `OrdersService` (telemetry + logging wrapped) | `orders/grpc_handler.go:31-41` |
| `StockService` | `stock` | `CreateItem`, `UpdateItem` | `req == nil \|\| req.Item == nil` → `InvalidArgument`; others from `StockService` | `stock/grpc_handler.go:52-64` |
| `StockService` | `stock` | `CheckIfItemIsInStock`, `GetItems` | Delegates to `StockService` | `stock/grpc_handler.go:29-50` |
| `CartService` | `cart` | `AddItem`, `RemoveItem`, `GetCart`, `ClearCart` | Store errors → `codes.Internal`; `GetCart` nil → empty `Cart` | `cart/grpc_handler.go:22-57` |

## Client Callers (Verified in Code)
- `gateway` → `orders` (`CreateOrder`, `GetOrder`, `GetCustomerOrders`), `stock` (`GetItems`, `CreateItem`, `UpdateItem`), `cart` (`AddItem`, `RemoveItem`, `GetCart`, `ClearCart`) (`gateway/gateway/grpc.go`, `gateway/http_handler.go`).
- `orders` → `stock` (`CheckIfItemIsInStock`) (`orders/main.go:86`).
- `payments` → `orders` (`UpdateOrder`, `GetOrder`) (`payments/main.go:92`).
- `stock` → `orders` (`UpdateOrder`?) (`stock/main.go:91`).
- `kitchen` → `orders` (`UpdateOrder`) (`kitchen/main.go:84`).
