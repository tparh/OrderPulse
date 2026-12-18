# Migration Decisions

Recorded on 2026-12-18 after human confirmation.

| ID | Topic | Decision | Notes |
| --- | --- | --- | --- |
| **D1** | Dev Sandbox login & in-memory payment mock | Preserve **only if the Go code actually has them**, behind an explicit dev-only flag that defaults to **OFF** and makes the service **refuse to start** when enabled with `NODE_ENV=production`. | Classified as a **Category B** security change (recorded in `category-b-decisions.md` once Go behaviour is verified in P0). |
| **D2** | Kafka client | **Resolved (`@confluentinc/kafka-javascript`)** by Spike **S2** (P4). | Fallback: `kafkajs`. `@confluentinc/kafka-javascript@1.11.1` verified on Node 24 with headers, manual `commitOffsets`, rebalance, and Go `stock` interop; requires `node:24-slim` (glibc) in Docker. |
| **D3** | Database layer | **Resolved (`drizzle-orm` + `pg`)** by Spike **S3** (P4). | Fallback: Prisma (`@prisma/client` with `$queryRaw`). Drizzle preserves `CHECK (quantity >= 0)` on introspection, expresses Go's atomic conditional `UPDATE ... WHERE quantity >= $1` natively, avoids `BigInt` JSON issues, and has no native engine binary. |
| **D4** | Migration style | Strangler migration (mixed Go/Node side-by-side in Docker Compose), one service at a time. | Not a clean-room rewrite. |
| **D5** | Workspace layout & Git branching | Branch `node-migration` created from `main`. All Node.js/TypeScript work lives in `NEW_IMPLEMENTATION/` (alongside existing `NEW_IMPLEMENTATION/frontend/`). `ORIGINAL_PROJECT/` is strictly read-only. | Adapts `node/` references in `PLAN.md` to `NEW_IMPLEMENTATION/`. |
