# S8: Authentication & Authorization Audit

## 1. JWT (`common/auth/jwt.go:17-98`)
- **Algorithm:** `HS256` (`jwt.SigningMethodHS256`, `:40, 56`), signed with `os.Getenv("JWT_SECRET_KEY")` (`:18`).
- **Claims (`CustomClaims`, `:22-27`):**
  - `customer_id` (string — holds user email!)
  - `role` (string — `"customer"` or `"admin"`)
  - `token_type` (`"access"` or `"refresh"`)
  - Standard `exp`, `iat`, `nbf`
- **TTLs:** Access token = `10 * time.Minute` (`:35`); Refresh token = `10 * 24 * time.Hour` (`:51`).
- **Refresh Storage:** Stateless JWT (not stored in Redis or Postgres; validated via signature + `token_type == "refresh"`, `:96-98`).

## 2. Passwords (`gateway/store.go:69, 142, 157-159`)
- **Algorithm:** `bcrypt` with `bcrypt.DefaultCost` (cost 10).

## 3. OTP Registration (`gateway/http_handler.go:199-450`)
- 6-digit numeric OTP via `crypto/rand` (`:199-205`).
- Stored in Redis `reg:otp:<email>` for 5 minutes with max `3` attempts (`:355`); 60s cooldown in `reg:cooldown:<email>`.
- **Sensitive:** Plaintext `otp` is published inside `user.otp_requested` Kafka payload (`:296-304`) and logged by `notification` (`notification/kafka_consumer.go:63`).

## 4. Google OAuth2 & Dev Sandbox (`gateway/http_handler.go:569-842`)
- **Real OAuth:** When `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are non-empty, generates 16-byte hex `state` saved in Redis `oauth:state:<state>` (10m TTL) and redirects to `https://accounts.google.com/o/oauth2/v2/auth`.
- **Dev Sandbox:** When `GOOGLE_CLIENT_ID == ""` or `GOOGLE_CLIENT_SECRET == ""`, `handleGoogleLogin` renders an HTML Dev Sandbox page (`:576-578, 603-679`) with preset links (`alex.google@stratum.com`, `adminEmail`) and a custom form pointing to `/api/auth/google/callback?code=mock_code&...`. `handleGoogleCallback` accepts any `code` starting with `mock_` (`:712-725`) without checking `GOOGLE_CLIENT_ID` or `NODE_ENV`!
  - **D1 Impact:** In Node, this Dev Sandbox mode will be gated behind an explicit dev-only flag that defaults to OFF and refuses to start if enabled with `NODE_ENV=production` (Category B).

## 5. Admin Assignment & RBAC (`gateway/http_handler.go:68-103, 153, 268, 790`)
- **Admin Assignment:** `role = "admin"` if `email == ADMIN_EMAIL || email == "admin@stratum.com" || email == "admin@oms.com"`.
- **RBAC:**
  - `authMiddleware` requires `Authorization: Bearer <token>`, sets `customerID` and `role`.
  - `adminAuthMiddleware` requires `role == "admin"` (`403` otherwise).
  - Customer order/cart mutations block `role == "admin"` (`403`).
  - Customer order routes enforce `param(:customerID) == token.customerID || role == "admin"` (`403`).
