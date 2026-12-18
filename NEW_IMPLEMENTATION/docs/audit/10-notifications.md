# S10: Notifications Audit

- **Source:** `ORIGINAL_PROJECT/Order-Management-service---go-Microservices/notification/main.go:14-69`, `notification/kafka_consumer.go:1-181`.
- **Consumer Group:** `notification-service-group` (`notification/kafka_consumer.go:35`).
- **Subscribed Topics:** `order.created`, `user.registered`, `user.otp_requested` (`notification/kafka_consumer.go:30-34`). *(Discrepancy: README claimed `order.paid`, actual code subscribes to `order.created` and only logs it at `:137-138`.)*
- **OTP Email (`user.otp_requested`):**
  - Logs OTP in plaintext to stdout (`notification/kafka_consumer.go:60-65`).
  - Subject: `"Your STRATUM Verification Code"` (`:67`).
  - Sends multipart/alternative (plain text + HTML) via `net/smtp` (`:68-90, 148-174`).
- **Welcome Email (`user.registered`):**
  - Subject: `"Welcome to STRATUM!"` (`:113`).
  - Supports `UserRegisteredPayload` or fallback `{customerID}` JSON (`:97-109`).
- **Fallback Mode:** When `SMTP_EMAIL == ""` or `SMTP_PASSWORD == ""`, logs recipient, subject, and plain-text body to stdout (`:149-154`).
- **SMTP Config:** `SMTP_HOST` (default `smtp.gmail.com`), `SMTP_PORT` (default `587`), `SMTP_EMAIL`, `SMTP_PASSWORD`, `SMTP_SENDER_NAME` (default `STRATUM`) (`notification/main.go:22-26`).
