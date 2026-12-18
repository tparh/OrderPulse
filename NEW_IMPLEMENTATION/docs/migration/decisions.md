# Migration Decisions

Recorded on 2026-12-18 after human confirmation.

| ID | Topic | Decision | Notes |
| --- | --- | --- | --- |
| **D1** | Dev Sandbox login & in-memory payment mock | Preserve **only if the Go code actually has them**, behind an explicit dev-only flag that defaults to **OFF** and makes the service **refuse to start** when enabled with `NODE_ENV=production`. | Classified as a **Category B** security change (recorded in `category-b-decisions.md` once Go behaviour is verified in P0). |
| **D2** | Kafka client | Pending Spike **S2** (P4). Default target: `@confluentinc/kafka-javascript`; fallback: `kafkajs`. | Must verify partitioner parity, offset-reset parity, and native addon builds. |
| **D3** | Database layer | Pending Spike **S3** (P4). Default target: Prisma (with `$queryRaw` for `SELECT ... FOR UPDATE`); fallback: Drizzle. | Must verify schema introspection parity against Go's `AutoMigrate` output. |
| **D4** | Migration style | Strangler migration (mixed Go/Node side-by-side in Docker Compose), one service at a time. | Not a clean-room rewrite. |
| **D5** | Workspace layout & Git branching | Branch `node-migration` created from `main`. All Node.js/TypeScript work lives in `NEW_IMPLEMENTATION/` (alongside existing `NEW_IMPLEMENTATION/frontend/`). `ORIGINAL_PROJECT/` is strictly read-only. | Adapts `node/` references in `PLAN.md` to `NEW_IMPLEMENTATION/`. |
