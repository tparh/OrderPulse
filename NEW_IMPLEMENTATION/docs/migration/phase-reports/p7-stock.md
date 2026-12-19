# P7 stock service — complete, awaiting review

## Work completed

- Reviewed the in-progress Node stock implementation against the Go source.
- Preserved the Go transaction item order in stock increment/decrement paths.
- Restored Go's legacy seed-price repair during stock database startup.
- Kept Go's acknowledgement behaviour when publishing stock-failure events fails, avoiding a retry that could double-decrement inventory.

## Evidence

- `npm run build` passed.
- `npm test` passed: 16 files and 23 tests.
- `npm run lint` passed.
- Stock source formatting check passed.
- `npm run test:integration` passed: all three Testcontainers suites passed, including stock's PostgreSQL 50-concurrent-decrement test.
- Node `stock` ran in the `stratum-baseline` mixed stack with the other services still on Go. Its logs show successful Consul/Kafka startup and a paid-order stock decrement.
- `tools/golden-master/npm run verify` passed three consecutive times against that mixed stack: 24 steps matched the golden recording with zero diffs each run.

## Result

Stock is **accepted for the P7 review gate**. The `p7-stock-done` tag is pending a commit because the worktree includes pre-existing uncommitted migration changes. No later service has been started.
