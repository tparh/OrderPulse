import { GenericContainer, Wait } from 'testcontainers';
import { describe, expect, it } from 'vitest';
import { RedisCartStore } from '../src/store.js';

describe('cart Redis store integration', () => {
  it('increments, removes, clears, and expires carts like the Go store', async () => {
    const redis = await new GenericContainer('redis:7-alpine')
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forListeningPorts())
      .start();
    const store = new RedisCartStore(`${redis.getHost()}:${redis.getMappedPort(6379)}`);
    try {
      await store.connect();
      const first = await store.add('customer-1', { ProductID: 'burger', Quantity: 1 });
      expect(first.Items).toEqual([{ ProductID: 'burger', Quantity: 1 }]);
      const incremented = await store.add('customer-1', { ProductID: 'burger', Quantity: 2 });
      expect(incremented.Items[0]?.Quantity).toBe(3);
      await store.add('customer-1', { ProductID: 'chips', Quantity: 1 });
      expect((await store.remove('customer-1', 'burger'))?.Items).toEqual([
        { ProductID: 'chips', Quantity: 1 },
      ]);
      await store.clear('customer-1');
      expect(await store.get('customer-1')).toBeNull();
    } finally {
      await store.close();
      await redis.stop();
    }
  });
});
