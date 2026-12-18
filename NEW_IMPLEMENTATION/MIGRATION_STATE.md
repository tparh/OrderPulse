# Migration state (update in every commit that changes status)
Current phase: P0 (Static Audit S1-S16 complete; Runtime Baseline R1-R8 blocked on Docker Desktop)
Last completed tag: none
Human gate pending: P0 (pending R1-R8 + reviewer falsification)
Decisions: D1 answered (dev-flag + prod refuse) | D2 pending spike S2 | D3 pending spike S3 | D4 strangler | D5 NEW_IMPLEMENTATION/ on branch node-migration
Services:  stock NOT_STARTED | cart NOT_STARTED | orders NOT_STARTED | payments NOT_STARTED | kitchen NOT_STARTED | notification NOT_STARTED | gateway NOT_STARTED
Open blockers: Docker Desktop Linux engine not running (required for P0 steps R1-R8)
Open UNKNOWNs: U1..U18 statically resolved in 16-discrepancies.md; runtime verification pending R1-R8
Next action: Start Docker Desktop and execute P0 runtime baseline R1-R8
