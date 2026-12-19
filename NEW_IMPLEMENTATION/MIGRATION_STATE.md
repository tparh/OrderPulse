# Migration state (update in every commit that changes status)
Current phase: P7 (Cart service migration) — CART COMPLETE
Last completed tag: p6-infra-done
Human gate pending: P7 cart review before orders migration
Decisions: D1 answered (dev-flag + prod refuse) | D2 resolved (@confluentinc/kafka-javascript) | D3 resolved (drizzle-orm + pg) | D4 strangler | D5 NEW_IMPLEMENTATION/ on branch node-migration
Services:  stock PARITY_PASSED (p7-stock-done) | cart PARITY_PASSED (tag pending commit) | orders NOT_STARTED | payments NOT_STARTED | kitchen NOT_STARTED | notification NOT_STARTED | gateway NOT_STARTED
Open blockers: none
Open UNKNOWNs: none
Next action: Review, commit, and tag cart; then begin P7 orders only after human approval.
