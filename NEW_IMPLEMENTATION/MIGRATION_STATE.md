# Migration state (update in every commit that changes status)
Current phase: P8 IN_PROGRESS (API E2E 34/34 passed; UI verification & nginx.conf decision pending)
Last completed tag: p7-gateway-done
Human gate pending: P8 — approve frontend/nginx.conf proxy_pass fix (or use Vite dev server) & enable Chrome remote debugging
Decisions: D1 answered (dev-flag + prod refuse) | D2 resolved (@confluentinc/kafka-javascript) | D3 resolved (drizzle-orm + pg) | D4 strangler | D5 NEW_IMPLEMENTATION/ on branch node-migration
Services: stock PARITY_PASSED (p7-stock-done) | cart PARITY_PASSED (p7-cart-done) | orders PARITY_PASSED (p7-orders-done) | payments PARITY_PASSED (p7-payments-done) | kitchen PARITY_PASSED (p7-kitchen-done) | notification PARITY_PASSED (p7-notification-done) | gateway PARITY_PASSED (p7-gateway-done)
Open blockers: (1) Pre-existing upstream bug in frontend/nginx.conf (proxy_pass $upstream/api/;) breaks /api/* on http://localhost:5173 (401 on public routes); (2) Chrome DevTools remote debugging disabled (chrome://inspect/#remote-debugging)
Open UNKNOWNs: none
Next action: Decide on frontend/nginx.conf fix (remove trailing /api/ from proxy_pass $upstream;), enable Chrome remote debugging for interactive browser E2E, finish F47, tag p8-frontend-done, then move to P9 (F48–F49) and P10 (F50). Also re-run clean Dockerfile.service builds once GitHub CDN connectivity recovers.
