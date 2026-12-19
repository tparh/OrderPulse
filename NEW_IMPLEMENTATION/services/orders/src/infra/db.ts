import pg from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { ProtoItem, ProtoOrder } from '@stratum/contracts-ts';

export interface OrdersStore {
  init: () => Promise<void>;
  create: (order: Omit<ProtoOrder, 'ID'>) => Promise<string>;
  get: (id: string, customerId: string) => Promise<ProtoOrder>;
  getByCustomer: (customerId: string) => Promise<ProtoOrder[]>;
  getAll: () => Promise<ProtoOrder[]>;
  update: (id: string, order: ProtoOrder) => Promise<void>;
  close: () => Promise<void>;
}

interface OrderRow { id: string; customer_id: string; status: string; payment_link: string | null; items: ProtoItem[] | string | null }
function toProto(row: OrderRow): ProtoOrder {
  const items = typeof row.items === 'string' ? JSON.parse(row.items) as ProtoItem[] : (row.items ?? []);
  return { ID: String(row.id), customerID: row.customer_id, Status: row.status, PaymentLink: row.payment_link ?? '', Items: items };
}

// Go: orders/store.go:16-142 | Inventory: F30-F33, F42
export class PostgresOrdersStore implements OrdersStore {
  private readonly pool: pg.Pool;
  // Kept as the selected database layer for this service; SQL mirrors the Go statements exactly.
  private readonly db: NodePgDatabase;
  constructor(dbUri: string) { this.pool = new pg.Pool({ connectionString: dbUri, max: 20 }); this.db = drizzle(this.pool); }
  async init(): Promise<void> {
    await this.pool.query(`CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY, customer_id VARCHAR(255) NOT NULL, status VARCHAR(255) NOT NULL, payment_link VARCHAR(255), items JSONB);`);
  }
  async create(order: Omit<ProtoOrder, 'ID'>): Promise<string> {
    const result = await this.pool.query<{ id: string }>('INSERT INTO orders (customer_id, status, payment_link, items) VALUES ($1, $2, $3, $4) RETURNING id', [order.customerID, order.Status, order.PaymentLink, JSON.stringify(order.Items)]);
    const id = result.rows[0]?.id;
    if (id === undefined) throw new Error('order insert returned no id');
    return String(id);
  }
  async get(id: string, customerId: string): Promise<ProtoOrder> {
    const admin = customerId === '' || customerId === '*' || customerId === 'admin';
    const result = admin
      ? await this.pool.query<OrderRow>('SELECT id, customer_id, status, payment_link, items FROM orders WHERE id = $1', [id])
      : await this.pool.query<OrderRow>('SELECT id, customer_id, status, payment_link, items FROM orders WHERE id = $1 AND customer_id = $2', [id, customerId]);
    const row = result.rows[0];
    if (!row) throw new Error('sql: no rows in result set');
    return toProto(row);
  }
  async getByCustomer(customerId: string): Promise<ProtoOrder[]> {
    const result = await this.pool.query<OrderRow>('SELECT id, customer_id, status, payment_link, items FROM orders WHERE customer_id = $1 ORDER BY id DESC', [customerId]);
    return result.rows.map(toProto);
  }
  async getAll(): Promise<ProtoOrder[]> { const result = await this.pool.query<OrderRow>('SELECT id, customer_id, status, payment_link, items FROM orders ORDER BY id DESC'); return result.rows.map(toProto); }
  async update(id: string, order: ProtoOrder): Promise<void> {
    await this.pool.query("UPDATE orders SET payment_link = CASE WHEN $1 != '' THEN $1 ELSE payment_link END, status = CASE WHEN $2 != '' THEN $2 ELSE status END WHERE id = $3", [order.PaymentLink, order.Status, id]);
  }
  async close(): Promise<void> { await this.pool.end(); }
}
