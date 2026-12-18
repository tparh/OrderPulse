# Spike S4: Razorpay Webhook Raw-Body Verification in Express 5

## Verdict: **PASS**

## What Was Tested
1. Mounted `express.raw({ type: 'application/json', limit: '64kb' })` on `POST /webhook` **before** global `express.json()` in Express `5.1.0`.
2. Verified HMAC-SHA256 hex digest using both `razorpay`'s `validateWebhookSignature(rawString, sig, secret)` and `crypto.timingSafeEqual` (matching Go `payments/http_handler.go:200-211`).
3. Tested three cases against a live Express 5 HTTP server:
   - Valid signature + non-canonical raw JSON payload (`"event": "payment_link.paid",  ...`): **200 OK**.
   - Re-serialized JSON body (whitespace changed) with original signature: **400 Bad Request**.
   - Wrong `X-Razorpay-Signature` header: **400 Bad Request**.

## Key Findings / Pitfalls for P7 (`services/payments`)
- Mount `express.raw({ type: 'application/json', limit: '64kb' })` on `POST /webhook` before any `express.json()` middleware so Express 5 does not parse/re-serialize the body before signature verification.
- **Fallback:** Custom `express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } })` if global JSON parsing is ever needed on the same router.
