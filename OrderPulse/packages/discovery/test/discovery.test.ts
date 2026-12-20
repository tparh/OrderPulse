import { afterEach, describe, expect, it, vi } from 'vitest';
import { discoverService, normalizeConsulBaseUrl, registerService } from '../src/index.js';

describe('@stratum/discovery', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('normalizes consul addresses with or without scheme', () => {
    expect(normalizeConsulBaseUrl('consul:8500')).toBe('http://consul:8500');
    expect(normalizeConsulBaseUrl('http://127.0.0.1:8500/')).toBe('http://127.0.0.1:8500');
  });

  it('discovers passing endpoints from Consul health API', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { Service: { ID: 'stock-1', Address: 'stock', Port: 2002 }, Node: { Address: '10.0.0.1' } },
          { Service: { ID: 'stock-2', Port: 2003 }, Node: { Address: '10.0.0.2' } },
        ]),
        { status: 200 },
      ),
    );

    const endpoints = await discoverService('consul:8500', 'stock');
    expect(endpoints).toEqual([
      { id: 'stock-1', host: 'stock', port: 2002 },
      { id: 'stock-2', host: '10.0.0.2', port: 2003 },
    ]);
  });

  it('registers 5s TTL check, heartbeats at 1s, reports errors, and deregisters cleanly', async () => {
    vi.useFakeTimers();
    const onHeartbeatError = vi.fn();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('', { status: 200 })) // register
      .mockResolvedValueOnce(new Response('', { status: 200 })) // heartbeat 1 ok
      .mockResolvedValueOnce(new Response('', { status: 500 })) // heartbeat 2 error
      .mockResolvedValueOnce(new Response('', { status: 200 })); // deregister

    const reg = await registerService({
      consulAddr: 'consul:8500',
      instanceId: 'cart-test-1',
      serviceName: 'cart',
      host: 'cart',
      port: 2005,
      onHeartbeatError,
    });

    const regBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(regBody.Check.TTL).toBe('5s');
    expect(regBody.Check.DeregisterCriticalServiceAfter).toBe('10s');

    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onHeartbeatError).toHaveBeenCalledTimes(1);

    await reg.deregister();
    expect(String(fetchSpy.mock.calls[3]?.[0])).toContain('/v1/agent/service/deregister/cart-test-1');
  });
});
