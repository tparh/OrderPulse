import { describe, expect, it } from 'vitest';
import { startConsulContainer, waitFor } from '@stratum/testkit';
import { discoverService, registerService } from '../src/index.js';

describe('@stratum/discovery integration (Testcontainers Consul)', () => {
  it('registers, heartbeats, discovers, and deregisters a service', async () => {
    const consul = await startConsulContainer();
    try {
      const reg = await registerService({
        consulAddr: consul.addr,
        instanceId: 'echo-1',
        serviceName: 'echo',
        host: '127.0.0.1',
        port: 33001,
        ttlSeconds: 5,
        heartbeatIntervalMs: 500,
      });

      const found = await waitFor(async () => {
        const eps = await discoverService(consul.addr, 'echo');
        return eps.length > 0 ? eps : null;
      }, 10000);

      expect(found[0]?.id).toBe('echo-1');
      expect(found[0]?.port).toBe(33001);

      await reg.deregister();

      const after = await discoverService(consul.addr, 'echo');
      expect(after).toHaveLength(0);
    } finally {
      await consul.stop();
    }
  });
});
