# S15: Environment Variables Audit

| Variable | Service(s) | Default | Required? | Source |
| --- | --- | --- | --- | --- |
| `HTTP_ADDR` | `gateway`, `payments` | `:8080` (`gateway`), `localhost:8081` (`payments`) | No | `gateway/main.go:26`, `payments/main.go:33` |
| `GRPC_ADDR` / `GRPC_ADDRESS` | `orders`, `stock`, `kitchen`, `cart`, `payments` | `localhost:2000..2005` (`payments` uses `GRPC_ADDRESS`) | No | `*/main.go` |
| `ADVERTISED_ADDR` | All 7 services | `localhost:<port>` | No | `*/main.go` |
| `CONSUL_ADDR` | All 7 services | `localhost:8500` | No | `*/main.go` |
| `JAEGER_ADDR` | All 7 services | `localhost:4318` | No | `*/main.go` |
| `KAFKA_BROKERS` | `gateway`, `orders`, `payments`, `stock`, `kitchen`, `notification` | `localhost:9092` | No | `*/main.go` |
| `REDIS_ADDR` | `gateway`, `cart` | `localhost:6379` | No | `gateway/main.go:32`, `cart/main.go:21` |
| `DB_URI` | `gateway`, `orders`, `payments`, `stock` | `postgres://postgres:password@localhost:543{5,3,4,6}/<db>?sslmode=disable` | No | `*/main.go` |
| `JWT_SECRET_KEY` | `gateway` (`common/auth`) | `""` *(empty if unset!)* | Yes (security) | `common/auth/jwt.go:18` |
| `GATEWAY_HTTP_ADDRESS` | `gateway`, `payments` | `http://localhost:8080` | No | `gateway/main.go:27`, `payments/main.go:38` |
| `PAYMENTS_HTTP_ADDR` | `gateway` | `http://localhost:8081` | No | `gateway/http_handler.go:994` |
| `FRONTEND_URL` | `gateway` | `http://localhost:5173` | No | `gateway/main.go:36` |
| `ADMIN_EMAIL` | `gateway` | `admin@stratum.com` | No | `gateway/main.go:37` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `gateway` | `""` (triggers Dev Sandbox if empty) | No | `gateway/main.go:33-34` |
| `GOOGLE_REDIRECT_URL` | `gateway` | `http://localhost:8080/api/auth/google/callback` | No | `gateway/main.go:35` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_ITEM_PRICES` | `payments` | `""` (triggers `inmem` if `KEY_ID` empty/`dummy_key`) | No | `payments/main.go:34-37` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_EMAIL`, `SMTP_PASSWORD`, `SMTP_SENDER_NAME` | `notification` | `smtp.gmail.com`, `587`, `""`, `""`, `STRATUM` | No | `notification/main.go:22-26` |
