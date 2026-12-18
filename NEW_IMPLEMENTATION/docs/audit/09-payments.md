# S9: Payments Audit

- **Source:** `payments/main.go`, `payments/service.go`, `payments/http_handler.go`, `payments/kafka_consumer.go`, `payments/processor/razorpay/razorpay.go`, `payments/processor/inmem/inmem.go`.
- **Payment Link Creation (`payments/service.go:20-33`, `payments/kafka_consumer.go:67-101`):**
  - Triggered by `order.created` Kafka event.
  - Calls `processor.CreatePaymentLink(o)` then calls `orders` gRPC `UpdateOrder` via `gateway.UpdateOrderAfterPaymentLink(ctx, o.ID, link)` (`payments/service.go:27`).
  - If `RAZORPAY_KEY_ID == ""` or `"dummy_key"`, uses `inmem.NewInmem()` (`payments/main.go:82-83`).
  - Otherwise uses `razorpay.NewProcessor(...)`: sends `POST https://api.razorpay.com/v1/payment_links` with Basic Auth, `amount` in paise (`int64`), `currency: "INR"`, `notes: {order_id, customer_id}`, `callback_url: <GATEWAY_HTTP_ADDRESS>/success.html?customerID=...&orderID=...` (`razorpay.go:68-120`).
- **Webhook (`payments/http_handler.go:141-211`):**
  - Mounted at `POST /webhook` on `:8081` (`http_handler.go:58`).
  - Reads raw body (max 64KB, `:147-148`), validates `X-Razorpay-Signature` via HMAC-SHA256 hex digest using `hmac.Equal` (`:200-211`).
  - Dedupes using `x-razorpay-event-id` header against Postgres `processed_events` table (`:158-165, 192-194`).
  - Only processes `event == "payment_link.paid"` (`:172-175`); extracts `order_id` and `customer_id` from `payload.payment_link.entity.notes` (`:177-178`); publishes `order.paid` with `Status: "paid"` (`:187`).
- **Verify Payment (`payments/http_handler.go:62-139`):**
  - Mounted at `POST /verify-payment` on `:8081` (called by gateway `POST /api/customers/:customerID/orders/:orderID/verify-payment`).
  - In mock mode (`keyID == "" || keySecret == "" || keyID == "dummy_key"`), immediately publishes `order.paid` (`:75-84`).
  - In live mode, queries `GET https://api.razorpay.com/v1/payment_links?count=25` and matches `notes.order_id` and `notes.customer_id` (`:87-138`).
- **Refunds (`payments/kafka_consumer.go:52-65`, `razorpay.go:149-152`):**
  - On `order.cancelled`, `order.failed`, `order.stock_failed`, calls `RefundPayment` (which is a no-op returning `nil` in both `razorpay` and `inmem`) and publishes `order.refunded`.
