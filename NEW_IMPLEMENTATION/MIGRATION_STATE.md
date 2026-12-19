# Migration state (update in every commit that changes status)
Current phase: P7 (Orders service migration) — ORDERS COMPLETE
Last completed tag: p7-orders-done (pending commit/tag/push)
Human gate pending: P7 orders review before payments migration
Decisions: D1 answered (dev-flag + prod refuse) | D2 resolved (@confluentinc/kafka-javascript) | D3 resolved (drizzle-orm + pg) | D4 strangler | D5 NEW_IMPLEMENTATION/ on branch node-migration
Services: stock PARITY_PASSED (p7-stock-done) | cart PARITY_PASSED (p7-cart-done) | orders PARITY_PASSED (p7-orders-done pending) | payments NOT_STARTED | kitchen NOT_STARTED | notification NOT_STARTED | gateway NOT_STARTED
Open blockers: none
Open UNKNOWNs: none
Next action: Review, commit, tag, and push orders; then begin P7 payments only after human approval.
