# S7: Redis Audit

Redis 7 (`REDIS_ADDR`, default `localhost:6379`) is used by **two** services (`cart` and `gateway`):

## 1. `cart` Service (`cart/store.go:16-101`)
- **Key Pattern:** `<customerID>` directly (e.g., `user@example.com`) — **NOT** `cart:<customer_id>` as README claimed (`cart/store.go:74, 91, 100`).
- **Value Serialization:** JSON-marshaled `pb.Cart` (`{"CustomerID": "...", "Items": [{"ProductID": "...", "Quantity": 1}]}`).
- **TTL:** `24 * time.Hour` (`86400s`), set/refreshed on every `saveCart` (`AddItem` and `RemoveItem`) (`cart/store.go:100`).
- **Atomicity:** `AddItem` and `RemoveItem` perform non-atomic `GetCart` → mutate in memory → `saveCart` (`cart/store.go:23-71`).

## 2. `gateway` Service (`gateway/http_handler.go`)
- **Registration OTP Intent (`reg:otp:<email>`):** JSON-marshaled `RegistrationIntent` (`name`, `email`, `passwordHash`, `role`, `otp`, `attempts`, `createdAt`), TTL `5 * time.Minute` (`gateway/http_handler.go:285-286`). Updated in-place on wrong OTP with remaining TTL (`:363-367`).
- **Registration OTP Cooldown (`reg:cooldown:<email>`):** Value `"1"`, TTL `60 * time.Second` (`gateway/http_handler.go:250, 291`).
- **Google OAuth CSRF State (`oauth:state:<16-byte-hex>`):** Value is `redirectPath` (default `"/"`), TTL `10 * time.Minute`, deleted on callback (`gateway/http_handler.go:588, 701-703`).
