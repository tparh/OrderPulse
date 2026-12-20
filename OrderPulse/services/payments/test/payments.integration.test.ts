import { GenericContainer, Wait } from 'testcontainers';
import { describe, expect, it } from 'vitest';
import { PostgresPaymentStore } from '../src/infra/db.js';

describe('payments PostgreSQL integration', () => {
  it('creates processed_events matching baseline schema and persists deduplication IDs', async () => {
    const container = await new GenericContainer('postgres:15-alpine')
      .withExposedPorts(5432)
      .withEnvironment({
        POSTGRES_USER: 'postgres',
        POSTGRES_PASSWORD: 'password',
        POSTGRES_DB: 'payments',
      })
      .withWaitStrategy(Wait.forListeningPorts())
      .start();

    const store = new PostgresPaymentStore(
      `postgres://postgres:password@${container.getHost()}:${container.getMappedPort(5432)}/payments?sslmode=disable`,
    );

    try {
      await store.init();
      expect(await store.hasEvent('evt_rzp_1')).toBe(false);
      await store.saveEvent('evt_rzp_1');
      expect(await store.hasEvent('evt_rzp_1')).toBe(true);
      await expect(store.saveEvent('evt_rzp_1')).rejects.toThrow();
    } finally {
      await store.close();
      await container.stop();
    }
  });
});
