import { pgTable, check, varchar, integer, bigint, timestamp } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/**
 * Introspected from Go-created `stock_items` table (Phase 4 Spike S3).
 * // Go: stock/store.go:34-44 | Inventory: F34-F37, F44
 */
export const stockItems = pgTable(
  'stock_items',
  {
    id: varchar('id', { length: 64 }).primaryKey().notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    quantity: integer('quantity').notNull(),
    priceId: varchar('price_id', { length: 128 }).default('').notNull(),
    price: bigint('price', { mode: 'number' }).default(9900).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow(),
  },
  (_table) => [check('stock_items_quantity_check', sql`quantity >= 0`)],
);
