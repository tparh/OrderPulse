# Migration state (update in every commit that changes status)
Current phase: P7 (Stock service migration) — STOCK COMPLETE
Last completed tag: p6-infra-done
Human gate pending: P7 stock review before cart migration
Decisions: D1 answered (dev-flag + prod refuse) | D2 resolved (@confluentinc/kafka-javascript) | D3 resolved (drizzle-orm + pg) | D4 strangler | D5 NEW_IMPLEMENTATION/ on branch node-migration
Services:  stock PARITY_PASSED (tag pending commit) | cart NOT_STARTED | orders NOT_STARTED | payments NOT_STARTED | kitchen NOT_STARTED | notification NOT_STARTED | gateway NOT_STARTED
Open blockers: none
Open UNKNOWNs: none
Next action: Review P7 stock evidence. Commit and tag `p7-stock-done` after reviewing the current worktree, then begin P7 cart only after human approval.
