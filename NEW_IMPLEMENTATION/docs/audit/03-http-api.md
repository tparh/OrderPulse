# S3: HTTP API Audit

## 1. Gateway Middleware & Global Behaviour
- **Framework:** Gin (`gin.New()`) with `gin.Logger()`, `gin.Recovery()`, and `rateLimitMiddleware()` (`gateway/main.go:71-72`).
- **Rate Limiter:** Global token bucket `rate.NewLimiter(5, 10)` (5 req/s, burst 10, **not per-IP**) returning `429 {"error": "Too many requests"}` (`gateway/main.go:140-149`).
- **CORS:** Not configured in `gateway/main.go` or `gateway/http_handler.go` (Vite dev proxy or Nginx handles same-origin in dev/prod).
- **Error JSON Shape:** `{"error": "<message>"}` via `common.WriteError` (`common/json.go:18-20`) or `c.AbortWithStatusJSON` (`gateway/http_handler.go:72,78,84,98`).
- **gRPC → HTTP Error Mapping (`gateway/http_handler.go:54-66`):**
  - `InvalidArgument`, `FailedPrecondition` → `400 Bad Request`
  - `NotFound` → `404 Not Found`
  - `Unauthenticated` → `401 Unauthorized`
  - All other codes → `500 Internal Server Error`

## 2. Gateway Routes (24 routes in `gateway/http_handler.go:105-143`)

### Public Routes (`gateway/http_handler.go:106-115`)
| Method | Path | Handler | Notes |
| --- | --- | --- | --- |
| `POST` | `/api/users/register` | `handleRegister` (`:145`) | Direct registration (no OTP); assigns `admin` if email matches `ADMIN_EMAIL` / `admin@stratum.com` / `admin@oms.com`; publishes `user.registered` |
| `POST` | `/api/users/register/send-otp` | `handleSendRegistrationOTP` | Stores `RegistrationIntent` in Redis; publishes `user.otp_requested` |
| `POST` | `/api/users/register/verify-otp` | `handleVerifyRegistrationOTP` | Verifies OTP, creates user, issues tokens, publishes `user.registered` |
| `POST` | `/api/users/register/resend-otp` | `handleResendRegistrationOTP` | Regenerates OTP, publishes `user.otp_requested` |
| `POST` | `/api/users/login` | `handleLogin` | Verifies email + bcrypt password, returns `AuthResponse` |
| `POST` | `/api/users/refresh` | `handleRefreshToken` | Validates refresh token, returns new access/refresh tokens |
| `GET` | `/api/auth/google/login` | `handleGoogleLogin` | Redirects to Google OAuth2 OR renders Dev Sandbox HTML when `GOOGLE_CLIENT_ID == ""` (`:650-679`) |
| `GET` | `/api/auth/google/callback` | `handleGoogleCallback` (`:681`) | Handles `mock_*` code or real Google token exchange; upserts user; redirects to `FRONTEND_URL/auth/callback?...` |

### Authenticated Customer Routes (`api.Use(authMiddleware())`, `:117-132`)
| Method | Path | Handler | Auth / RBAC |
| --- | --- | --- | --- |
| `POST` | `/api/customers/:customerID/orders` | `handleCreateOrder` (`:1031`) | Blocks `role == "admin"` (`403`); enforces `customerID == token.customerID` (`403`) |
| `GET` | `/api/customers/:customerID/orders` | `handleGetCustomerOrders` (`:927`) | Allows `customerID == token.customerID` OR `role == "admin"` (`403`) |
| `GET` | `/api/customers/:customerID/orders/:orderID` | `handleGetOrder` (`:904`) | Allows `customerID == token.customerID` OR `role == "admin"` (`403`) |
| `GET` | `/api/customers/:customerID/orders/:orderID/status` | `handleGetOrderStatus` (`:949`) | Same as above; returns `{"status": o.Status}` |
| `POST` | `/api/customers/:customerID/orders/:orderID/verify-payment` | `handleVerifyOrderPayment` (`:972`) | Same as above; proxies to `PAYMENTS_HTTP_ADDR + "/verify-payment"` if not already `paid`/`ready` |
| `POST` | `/api/customers/:customerID/orders/:orderID/cancel` | `handleCancelOrder` (`:1221`) | Same as above; rejects `ready` / `cancelled` / `refunded` (`400`); publishes `order.cancelled` |
| `GET` | `/api/inventory` | `handleGetInventory` (`:1016`) | Any authenticated user; calls `StockService.GetItems` |
| `GET` | `/api/cart` | `handleGetCart` (`:844`) | Uses `customerID` from JWT |
| `POST` | `/api/cart/items` | `handleAddToCart` (`:855`) | Blocks `role == "admin"` (`403`); uses `customerID` from JWT |
| `DELETE` | `/api/cart/items/:productID` | `handleRemoveFromCart` (`:879`) | Uses `customerID` from JWT |
| `DELETE` | `/api/cart` | `handleClearCart` (`:894`) | Uses `customerID` from JWT |

### Admin Routes (`admin.Use(authMiddleware(), adminAuthMiddleware())`, `:134-142`)
| Method | Path | Handler | Notes |
| --- | --- | --- | --- |
| `POST` | `/api/admin/inventory` | `handleAdminCreateInventory` (`:1094`) | Defaults `Price < 100` to `9900`; returns `201` |
| `PUT` | `/api/admin/inventory/:id` | `handleAdminUpdateInventory` (`:1135`) | Sets `req.ID = id`; returns `200` |
| `GET` | `/api/admin/orders` | `handleAdminGetOrders` (`:1171`) | Calls `GetCustomerOrders(ctx, "")` |
| `POST` | `/api/admin/orders/:orderID/cancel` | `handleAdminCancelOrder` (`:1270`) | Calls `GetOrder(ctx, orderID, "")`; publishes `order.cancelled` |
| `GET` | `/api/admin/analytics` | `handleAdminGetAnalytics` (`:1190`) | Computes `orderVolume` and `statusBreakdown` from `GetCustomerOrders(ctx, "")` |

## 3. Payments HTTP Routes (`payments/http_handler.go:57-60`, port `:8081`)
| Method | Path | Handler | Notes |
| --- | --- | --- | --- |
| `POST` | `/webhook` | `handlePaymentWebhook` (`:141`) | Max body 64KB; verifies `X-Razorpay-Signature` HMAC-SHA256 over raw body; dedupes via `x-razorpay-event-id`; handles `payment_link.paid`; publishes `order.paid` |
| `POST` | `/verify-payment` | `handleVerifyPayment` (`:62`) | Called by gateway; supports in-memory mock (`keyID == "" || keySecret == "" || keyID == "dummy_key"`) or queries Razorpay `/v1/payment_links?count=25` |
