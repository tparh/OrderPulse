import { GenericContainer, Wait } from 'testcontainers';
import { describe, expect, it } from 'vitest';
import { PostgresGatewayStore } from '../src/infra/db.js';

describe('gateway PostgreSQL integration', () => {
  it('creates users schema matching baseline and supports bcrypt auth + OAuth upsert', async () => {
    const container = await new GenericContainer('postgres:15-alpine')
      .withExposedPorts(5432)
      .withEnvironment({
        POSTGRES_USER: 'postgres',
        POSTGRES_PASSWORD: 'password',
        POSTGRES_DB: 'gateway',
      })
      .withWaitStrategy(Wait.forListeningPorts())
      .start();

    const store = new PostgresGatewayStore(
      `postgres://postgres:password@${container.getHost()}:${container.getMappedPort(5432)}/gateway?sslmode=disable`,
    );

    try {
      await store.init();
      const user = await store.createUser({
        email: 'alice@stratum.test',
        password: 'Password123!',
        name: 'Alice',
        role: 'customer',
      });
      expect(await store.emailExists('alice@stratum.test')).toBe(true);
      expect(await store.verifyPassword(user.password, 'Password123!')).toBe(true);
      expect(await store.verifyPassword(user.password, 'wrong')).toBe(false);

      const firstOAuth = await store.upsertOAuthUser({
        email: 'oauth@stratum.test',
        name: 'OAuth User',
        role: 'customer',
        provider: 'google',
        providerId: 'gid-1',
        avatarUrl: 'https://example.com/a.png',
      });
      expect(firstOAuth.isNew).toBe(true);

      const secondOAuth = await store.upsertOAuthUser({
        email: 'oauth@stratum.test',
        name: 'OAuth User',
        role: 'customer',
        provider: 'google',
        providerId: 'gid-1',
        avatarUrl: 'https://example.com/a.png',
      });
      expect(secondOAuth.isNew).toBe(false);
    } finally {
      await store.close();
      await container.stop();
    }
  });
});
