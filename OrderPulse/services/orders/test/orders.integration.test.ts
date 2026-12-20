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

      // Delayed waiting_payment must not regress paid order or overwrite payment_link
      expect(
        await store.update(id, { ...(await store.get(id, 'customer')), Status: 'waiting_payment', PaymentLink: 'https://stale' }),
      ).toMatchObject({ ID: id, Status: 'paid', PaymentLink: 'https://pay.example/link' });

      // Out-of-order cancellation race (Decision B2): cancelled -> delayed order.created -> refunded -> delayed ready
      const id2 = await store.create({ customerID: 'customer', Status: 'pending', PaymentLink: '', Items: [{ ID: '2', Name: 'Chips', Quantity: 1, PriceID: 'p2', Price: '9900' }] });
      const base2 = await store.get(id2, 'customer');
      await expect(store.update(id2, { ...base2, Status: 'cancelled' })).resolves.toMatchObject({ ID: id2, Status: 'cancelled', PaymentLink: '' });
      await expect(store.update(id2, { ...base2, Status: 'waiting_payment', PaymentLink: 'https://late.example/link' })).resolves.toMatchObject({ ID: id2, Status: 'cancelled', PaymentLink: '' });
      await expect(store.update(id2, { ...base2, Status: 'refunded' })).resolves.toMatchObject({ ID: id2, Status: 'refunded', PaymentLink: '' });
      await expect(store.update(id2, { ...base2, Status: 'waiting_payment', PaymentLink: 'https://late2.example/link' })).resolves.toMatchObject({ ID: id2, Status: 'refunded', PaymentLink: '' });
      await expect(store.update(id2, { ...base2, Status: 'ready' })).resolves.toMatchObject({ ID: id2, Status: 'refunded', PaymentLink: '' });
      await expect(store.update(id2, { ...base2, Status: 'cancelled' })).resolves.toMatchObject({ ID: id2, Status: 'refunded', PaymentLink: '' });

      // Terminal ready blocks late cancellation/refund (P8 kitchen race protection)
      await expect(store.update(id, { ...(await store.get(id, 'customer')), Status: 'ready' })).resolves.toMatchObject({ ID: id, Status: 'ready' });
      await expect(store.update(id, { ...(await store.get(id, 'customer')), Status: 'cancelled' })).resolves.toMatchObject({ ID: id, Status: 'ready' });
    } finally { await store.close(); await container.stop(); }
  });
});
