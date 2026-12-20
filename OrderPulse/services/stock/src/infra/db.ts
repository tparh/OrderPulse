import { asc, and, eq, gte, inArray, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { ProtoItem } from '@stratum/contracts-ts';
import { stockItems } from './schema.js';

export interface StockStore {
  getItems: (ids: string[]) => Promise<ProtoItem[]>;
  createItem: (item: ProtoItem) => Promise<ProtoItem>;
  updateItem: (item: ProtoItem) => Promise<ProtoItem>;
  decrementItems: (items: Array<{ ID: string; Quantity: number }>) => Promise<void>;
  incrementItems: (items: Array<{ ID: string; Quantity: number }>) => Promise<void>;
  close: () => Promise<void>;
}

function rowToProtoItem(row: typeof stockItems.$inferSelect): ProtoItem {
  return {
    ID: row.id,
    Name: row.name,
    Quantity: row.quantity,
    PriceID: row.priceId,
    Price: String(row.price),
  };
}

/**
 * PostgreSQL store for stock service using Drizzle ORM.
 * // Go: stock/store.go:21-205 | Inventory: F34-F37, F44
 */
export class PostgresStockStore implements StockStore {
  private readonly pool: pg.Pool;
  private readonly db: NodePgDatabase;

  constructor(dbUri: string) {
    this.pool = new pg.Pool({ connectionString: dbUri, max: 20 });
    this.db = drizzle(this.pool);
  }

  /**
   * Ensures `stock_items` exists and seeds default items if empty (matching Go NewPostgresStore).
   * // Go: stock/store.go:34-70
   */
  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS stock_items (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        quantity INT NOT NULL CHECK (quantity >= 0),
        price_id VARCHAR(128) NOT NULL DEFAULT '',
        price BIGINT NOT NULL DEFAULT 9900,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS price BIGINT NOT NULL DEFAULT 9900;
    `);

    const countRes = await this.pool.query<{ count: string }>(
      'SELECT COUNT(*) AS count FROM stock_items',
    );
    const count = Number.parseInt(countRes.rows[0]?.count ?? '0', 10);
    if (count === 0) {
      await this.pool.query(`
        INSERT INTO stock_items (id, name, quantity, price_id, price) VALUES
          ('1', 'Cheese Burger', 20, 'price_1PA7xYRoHcnwnsLn4CrfWAvG', 19900),
          ('2', 'Potato Chips', 10, 'price_1PBaC2RoHcnwnsLnYLWpx1CK', 9900),
          ('3', 'Parmesan Truffle Fries', 15, '', 14900)
        ON CONFLICT (id) DO NOTHING;
      `);
    }

    // The Go service repairs prices on pre-existing seed rows after startup.
    // Keep that behaviour for databases initialized before price values existed.
    await this.pool.query(`
      UPDATE stock_items SET price = 19900 WHERE id = '1' AND (price = 0 OR price = 9900);
      UPDATE stock_items SET price = 9900 WHERE id = '2' AND price = 0;
      UPDATE stock_items SET price = 14900 WHERE id = '3' AND (price = 0 OR price = 9900);
    `);
  }

  async getItems(ids: string[]): Promise<ProtoItem[]> {
    // Go: stock/store.go:88-118 | Inventory: F35
    const rows =
      ids.length === 0
        ? await this.db.select().from(stockItems).orderBy(asc(stockItems.id))
        : await this.db
            .select()
            .from(stockItems)
            .where(inArray(stockItems.id, ids))
            .orderBy(asc(stockItems.id));
    return rows.map(rowToProtoItem);
  }

  async createItem(item: ProtoItem): Promise<ProtoItem> {
    // Go: stock/store.go:120-139 | Inventory: F36
    const priceNum = Number.parseInt(item.Price || '0', 10);
    const insertPrice = Number.isFinite(priceNum) && priceNum > 0 ? priceNum : 9900;

    const [row] = await this.db
      .insert(stockItems)
      .values({
        id: item.ID,
        name: item.Name,
        quantity: item.Quantity,
        priceId: item.PriceID,
        price: insertPrice,
      })
      .onConflictDoUpdate({
        target: stockItems.id,
        set: {
          name: item.Name,
          quantity: item.Quantity,
          priceId: item.PriceID !== '' ? item.PriceID : sql`${stockItems.priceId}`,
          price:
            insertPrice > 0 && Number.isFinite(priceNum) && priceNum > 0
              ? priceNum
              : sql`${stockItems.price}`,
          updatedAt: sql`NOW()`,
        },
      })
      .returning();

    if (!row) throw new Error(`Failed to upsert item ${item.ID}`);
    return rowToProtoItem(row);
  }

  async updateItem(item: ProtoItem): Promise<ProtoItem> {
    // Go: stock/store.go:141-162 | Inventory: F37
    const priceNum = Number.parseInt(item.Price || '0', 10);
    const [row] = await this.db
      .update(stockItems)
      .set({
        name: item.Name !== '' ? item.Name : sql`${stockItems.name}`,
        quantity: item.Quantity,
        priceId: item.PriceID !== '' ? item.PriceID : sql`${stockItems.priceId}`,
        price: Number.isFinite(priceNum) && priceNum > 0 ? priceNum : sql`${stockItems.price}`,
        updatedAt: sql`NOW()`,
      })
      .where(eq(stockItems.id, item.ID))
      .returning();

    if (!row) {
      throw new Error(`item with id ${item.ID} not found`);
    }
    return rowToProtoItem(row);
  }

  async decrementItems(items: Array<{ ID: string; Quantity: number }>): Promise<void> {
    // Go: stock/store.go:164-187 | Inventory: F44
    await this.db.transaction(async (tx) => {
      // Preserve Go's request/event order. Ordered locking is a separate
      // Category A improvement, not part of this parity swap.
      for (const item of items) {
        const updated = await tx
          .update(stockItems)
          .set({
            quantity: sql`${stockItems.quantity} - ${item.Quantity}`,
            updatedAt: sql`NOW()`,
          })
          .where(and(eq(stockItems.id, item.ID), gte(stockItems.quantity, item.Quantity)))
          .returning({ id: stockItems.id });

        if (updated.length === 0) {
          throw new Error(`insufficient stock or item not found: ${item.ID}`);
        }
      }
    });
  }

  async incrementItems(items: Array<{ ID: string; Quantity: number }>): Promise<void> {
    // Go: stock/store.go:189-205 | Inventory: F44
    await this.db.transaction(async (tx) => {
      // Go preserves the input order here as well.
      for (const item of items) {
        await tx
          .update(stockItems)
          .set({
            quantity: sql`${stockItems.quantity} + ${item.Quantity}`,
            updatedAt: sql`NOW()`,
          })
          .where(eq(stockItems.id, item.ID));
      }
    });
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
