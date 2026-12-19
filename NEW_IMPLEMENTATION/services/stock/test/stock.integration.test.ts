import { GenericContainer, Wait } from 'testcontainers';
import { describe, expect, it } from 'vitest';
import { PostgresStockStore } from '../src/infra/db.js';

describe('stock PostgresStockStore integration (Testcontainers)', () => {
  it('seeds default items and handles 50 concurrent decrements without oversell', async () => {
    const pg = await new GenericContainer('postgres:15-alpine')
      .withExposedPorts(5432)
      .withEnvironment({
        POSTGRES_USER: 'postgres',
        POSTGRES_PASSWORD: 'password',
        POSTGRES_DB: 'stock',
      })
      .withWaitStrategy(Wait.forListeningPorts())
      .start();

    const dbUri = `postgres://postgres:password@${pg.getHost()}:${pg.getMappedPort(5432)}/stock?sslmode=disable`;
    const store = new PostgresStockStore(dbUri);

    try {
      // Retry init briefly while postgres finishes accepting connections
      for (let i = 0; i < 10; i++) {
        try {
          await store.init();
          break;
        } catch (err) {
          if (i === 9) throw err;
          await new Promise((r) => setTimeout(r, 500));
        }
      }

      const seeded = await store.getItems([]);
      expect(seeded).toHaveLength(3);
      expect(seeded[0]?.Price).toBe('19900');

      // Item '2' (Potato Chips) is seeded with quantity 10; run 50 concurrent decrements of 1
      const results = await Promise.allSettled(
        Array.from({ length: 50 }, () => store.decrementItems([{ ID: '2', Quantity: 1 }])),
      );
      const succeeded = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.filter((r) => r.status === 'rejected').length;

      expect(succeeded).toBe(10);
      expect(failed).toBe(40);

      const [after] = await store.getItems(['2']);
      expect(after?.Quantity).toBe(0);

      // Compensation increment restores quantity
      await store.incrementItems([{ ID: '2', Quantity: 2 }]);
      const [restored] = await store.getItems(['2']);
      expect(restored?.Quantity).toBe(2);
    } finally {
      await store.close();
      await pg.stop();
    }
  });
});
