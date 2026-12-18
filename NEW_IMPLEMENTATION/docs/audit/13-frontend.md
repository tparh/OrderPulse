# S13: Frontend Audit

- **Source:** `ORIGINAL_PROJECT/Order-Management-service---go-Microservices/frontend/` (also copied to `NEW_IMPLEMENTATION/frontend/`).
- **API Client (`frontend/src/lib/api/client.ts:1-218`):**
  - `API_BASE = import.meta.env.VITE_API_BASE_URL || ''` (`:3`).
  - Token storage in `localStorage`: `stratum_access_token`, `stratum_refresh_token`, `stratum_customer_id` (with fallback reads for `nexus_*`) (`:5-30`).
  - Decodes JWT payload client-side to read `role` (`:50-55`).
  - Auto-refreshes on `401` via `POST /api/users/refresh` with `{ refreshToken }` (`:84-116, 152-191`).
  - Parses both PascalCase (`AccessToken`, `RefreshToken`, `CustomerID`) and camelCase (`accessToken`, `refreshToken`, `customerID`) (`:105-107`, `services.ts:36-38, 61-63, 77-79`).
  - Error extraction reads `errData.error || errData.message` (`:197`).
- **API Calls (`frontend/src/lib/api/services.ts:1-233`):**
  - `authApi`: `/api/users/register/send-otp`, `/api/users/register/verify-otp`, `/api/users/register/resend-otp`, `/api/users/register`, `/api/users/login`, `/api/users/refresh`.
  - `inventoryApi`: `GET /api/inventory`.
  - `cartApi`: `GET /api/cart`, `POST /api/cart/items`, `DELETE /api/cart/items/:id`, `DELETE /api/cart`.
  - `ordersApi`: `POST /api/customers/:id/orders`, `GET /api/customers/:id/orders`, `GET /api/customers/:id/orders/:orderId`, `GET /api/customers/:id/orders/:orderId/status`, `POST /api/customers/:id/orders/:orderId/verify-payment`, `POST /api/customers/:id/orders/:orderId/cancel`.
  - `adminApi`: `POST /api/admin/inventory`, `PUT /api/admin/inventory/:id`, `GET /api/admin/orders`, `POST /api/admin/orders/:id/cancel`, `GET /api/admin/analytics`.
