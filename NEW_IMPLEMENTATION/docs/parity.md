# Parity Harness (`tools/golden-master`)

## Purpose
Proves behavioural equivalence between the Go baseline stack and Node.js services (both in mixed strangler mode and all-Node mode) without modifying the Go source or frontend.

## How It Works
- **`src/parity.mjs --record`**: Executes the full HTTP, Razorpay webhook, Kafka Saga, and direct gRPC contract suite against the running stack, normalizes volatile fields (`src/normalizer.mjs`: JWTs, numeric IDs, timestamps, payment links, email/customerIDs), and saves `recordings/golden.json`.
- **`src/parity.mjs --verify`**: Re-runs the exact suite and performs a deep structural diff against `recordings/golden.json`. Any unexplained diff exits non-zero.

## Flakiness Gate
Per `PLAN.md` Section 7, `npm run verify` must pass **3 consecutive runs** against the Go baseline stack before Phase 1 is complete.
