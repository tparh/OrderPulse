# S18: Typed Dependency Map & Proposed Migration Order

## 1. Service & Infrastructure Dependency Graph (Verified in Code)

### Synchronous Edges (gRPC / HTTP)
- `gateway` --[gRPC `CartService`]--> `cart`
- `gateway` --[gRPC `OrderService`]--> `orders`
- `gateway` --[gRPC `StockService`]--> `stock`
- `gateway` --[HTTP `POST /verify-payment`]--> `payments`
- `orders` --[gRPC `StockService.CheckIfItemIsInStock`]--> `stock`
- `payments` --[gRPC `OrderService.UpdateOrder`]--> `orders`
- `stock` --[gRPC `OrderService.GetOrder`]--> `orders` *(in `stock/kafka_consumer.go:56, 80` when `o.Items` is empty)*
- `kitchen` --[gRPC `OrderService.UpdateOrder`]--> `orders` *(in `kitchen/kafka_consumer.go:64`)*

### Asynchronous Edges (Kafka)
- `gateway` --[produces `user.otp_requested`, `user.registered`]--> `notification`
- `gateway` --[produces `order.cancelled`]--> `orders`, `payments`, `stock`, `kitchen`
- `orders` --[produces `order.created`]--> `payments`, `notification`
- `payments` --[produces `order.paid`]--> `orders`, `stock`, `kitchen`
- `payments` --[produces `order.refunded`]--> `orders`
- `payments` --[produces `order.failed`]--> `orders`, `payments`, `stock`, `kitchen`
- `stock` --[produces `order.stock_failed`]--> `orders`, `payments`
- `stock` --[produces `order.failed`]--> `orders`, `payments`, `stock`, `kitchen`

### Storage & External Edges
- `gateway` → `gateway-postgres` (`users`), `redis` (`reg:otp:*`, `reg:cooldown:*`, `oauth:state:*`)
- `cart` → `redis` (`<customerID>`)
- `orders` → `orders-postgres` (`orders`)
- `payments` → `payments-postgres` (`processed_events`), Razorpay HTTPS API
- `stock` → `stock-postgres` (`stock_items`)
- `notification` → Gmail SMTP (`net/smtp`)
- All 7 services → `consul` (`:8500`), `jaeger` (`:4318`)

## 2. Topological Migration Order
1. **`cart`** (zero service dependencies; only Redis + Consul)
2. **`stock`** (only calls `orders.GetOrder` as fallback when Kafka payload omits `Items`, which `orders.CreateOrder` always populates)
3. **`orders`** (calls `stock.CheckIfItemIsInStock`, which is already migrated or Go)
4. **`payments`** (calls `orders.UpdateOrder`)
5. **`kitchen`** (calls `orders.UpdateOrder`)
6. **`notification`** (pure Kafka consumer + SMTP)
7. **`gateway`** (depends on `cart`, `orders`, `stock`, `payments`, `redis`, `gateway-postgres`, Kafka)

*(Note: `stock` and `cart` can be swapped in either order; `stock → cart → orders → payments → kitchen → notification → gateway` from `PLAN.md` remains valid.)*
