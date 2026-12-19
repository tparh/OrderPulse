import { GenericContainer, Wait } from 'testcontainers';
import { describe, expect, it } from 'vitest';
import { PostgresOrdersStore } from '../src/infra/db.js';

describe('orders PostgreSQL integration', () => {
  it('uses the Go orders schema and preserves get/update/list semantics', async () => {
    const container = await new GenericContainer('postgres:15-alpine').withExposedPorts(5432).withEnvironment({ POSTGRES_USER: 'postgres', POSTGRES_PASSWORD: 'password', POSTGRES_DB: 'orders' }).withWaitStrategy(Wait.forListeningPorts()).start();
    const store = new PostgresOrdersStore(`postgres://postgres:password@${container.getHost()}:${container.getMappedPort(5432)}/orders?sslmode=disable`);
    try {
      await store.init();
      const id = await store.create({ customerID: 'customer', Status: 'pending', PaymentLink: '', Items: [{ ID: '1', Name: 'Burger', Quantity: 2, PriceID: 'p1', Price: '19900' }] });
      expect((await store.get(id, 'customer')).Items[0]?.Quantity).toBe(2);
      await store.update(id, { ...(await store.get(id, 'customer')), Status: 'paid', PaymentLink: 'https://pay.example/link' });
      await expect(store.get(id, 'other')).rejects.toThrow('sql: no rows');
      expect((await store.getAll())[0]).toMatchObject({ ID: id, Status: 'paid', PaymentLink: 'https://pay.example/link' });
    } finally { await store.close(); await container.stop(); }
  });
});
