import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { pgTable, timestamp, varchar } from 'drizzle-orm/pg-core';
import pg from 'pg';

export const processedEvents = pgTable('processed_events', {
  eventId: varchar('event_id', { length: 255 }).primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: false }).default(sql`CURRENT_TIMESTAMP`),
});

export interface PaymentStore {
  init(): Promise<void>;
  hasEvent(eventId: string): Promise<boolean>;
  saveEvent(eventId: string): Promise<void>;
  close(): Promise<void>;
}

// Go: payments/store.go:12-63 | Baseline: baseline/schema/payments.sql | Inventory: F28
export class PostgresPaymentStore implements PaymentStore {
  private readonly pool: pg.Pool;
  private readonly db: NodePgDatabase;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString });
    this.db = drizzle(this.pool);
  }

  async init(): Promise<void> {
    await this.pool.query('SELECT 1');
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS processed_events (
        event_id VARCHAR(255) PRIMARY KEY,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
  }

  async hasEvent(eventId: string): Promise<boolean> {
    const result = await this.pool.query<{ event_id: string }>(
      'SELECT event_id FROM processed_events WHERE event_id = $1',
      [eventId],
    );
    return result.rowCount !== null && result.rowCount > 0;
  }

  async saveEvent(eventId: string): Promise<void> {
    await this.db.insert(processedEvents).values({ eventId });
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
