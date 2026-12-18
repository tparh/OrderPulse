# Spike S3: Database Layer (Prisma vs Drizzle) & Concurrent Locking

## Verdict: **PASS — Choose `drizzle-orm` + `pg` (Decision D3)**

## Comparison
| Criterion | `drizzle-orm` + `pg` | `prisma` (`@prisma/client`) |
| --- | --- | --- |
| Schema introspection against Go `stock` DB | Introspected `stock_items` (7 columns + `CHECK (quantity >= 0)` constraint) cleanly | Introspected `stock_items`, but warned that `stock_items_quantity_check` (`CHECK`) is unsupported and omitted |
| 50-concurrent decrement (`qty=10`) | **10 succeeded, 40 failed, final qty = 0** (atomic `UPDATE ... WHERE id = $1 AND quantity >= 1` via typed Drizzle query builder) | **10 succeeded, 40 failed, final qty = 0** (required `$queryRaw` `SELECT ... FOR UPDATE` + `$executeRaw`) |
| Money / `BIGINT` (`price`) handling | `bigint({ mode: 'number' })` returns JS `number` matching Go `int64` JSON output | Returns JS `BigInt`, which throws on `JSON.stringify` without manual conversion |
| Runtime footprint | Pure JS/TS (`pg`), zero native query engine binary | Bundles native Rust query engine binary |

## What Was Tested
1. Initialized the live `stock` PostgreSQL 15 instance (`localhost:5436`) using the Go `stock` container (`Seeded default stock items into PostgreSQL`).
2. Ran both `npx prisma db pull` and `npx drizzle-kit pull` against the Go-created schema.
3. Ran 50 concurrent transactions starting from `quantity = 10`, each attempting to decrement by `1`:
   - Prisma (`SELECT ... FOR UPDATE` + `UPDATE` via `$transaction`): `{ succeeded: 10, failed: 40, finalQty: 0, priceType: 'bigint' }`.
   - Drizzle (atomic `UPDATE stock_items SET quantity = quantity - 1 WHERE id = ... AND quantity >= 1` via `db.transaction`, matching Go `stock/store.go:164-187`): `{ succeeded: 10, failed: 40, finalQty: 0, priceType: 'number' }`.

## Key Findings / Pitfalls for P5–P7
- Note: `drizzle-kit pull` emitted `.default(')` on `price_id` (`DEFAULT ''` in Postgres) — always review introspected defaults in generated `schema.ts`.
- **Fallback:** `@prisma/client` with `$queryRaw` / `$executeRaw` for row-level locks and explicit `BigInt` → `Number` serialization.
