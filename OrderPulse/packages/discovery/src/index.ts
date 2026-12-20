import * as grpc from '@grpc/grpc-js';

export interface ServiceEndpoint {
  id: string;
  host: string;
  port: number;
}

export interface RegisterServiceOptions {
  consulAddr: string;
  instanceId: string;
  serviceName: string;
  host: string;
  port: number;
  ttlSeconds?: number;
  heartbeatIntervalMs?: number;
  onHeartbeatError?: (err: Error) => void;
}

export interface ConsulRegistration {
  instanceId: string;
  deregister: () => Promise<void>;
}

export function normalizeConsulBaseUrl(consulAddr: string): string {
  const trimmed = consulAddr.trim().replace(/\/+$/, '');
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

/**
 * Discovers passing instances of `serviceName` from Consul.
 * // Go: common/discovery/consul/consul.go:64-76 | Inventory: F48
 */
export async function discoverService(
  consulAddr: string,
  serviceName: string,
): Promise<ServiceEndpoint[]> {
  const baseUrl = normalizeConsulBaseUrl(consulAddr);
  const res = await fetch(
    `${baseUrl}/v1/health/service/${encodeURIComponent(serviceName)}?passing=true`,
  );
  if (!res.ok) {
    throw new Error(`Consul discover failed (${res.status}) for ${serviceName}`);
  }
  const entries = (await res.json()) as Array<{
    Service?: { ID?: string; Address?: string; Port?: number };
    Node?: { Address?: string };
  }>;

  return entries
    .filter((e) => e.Service?.Port !== undefined)
    .map((e) => ({
      id: e.Service?.ID ?? '',
      host: e.Service?.Address || e.Node?.Address || '127.0.0.1',
      port: e.Service?.Port ?? 0,
    }));
}

/**
 * Registers a service instance in Consul with a 5s TTL check and 1s heartbeat loop.
 * // Go: common/discovery/consul/consul.go:30-62 | Inventory: F48
 */
export async function registerService(
  options: RegisterServiceOptions,
): Promise<ConsulRegistration> {
  const baseUrl = normalizeConsulBaseUrl(options.consulAddr);
  const ttlSeconds = options.ttlSeconds ?? 5;
  const heartbeatMs = options.heartbeatIntervalMs ?? 1000;

  const regRes = await fetch(`${baseUrl}/v1/agent/service/register`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ID: options.instanceId,
      Name: options.serviceName,
      Address: options.host,
      Port: options.port,
      Check: {
        CheckID: `service:${options.instanceId}`,
        TTL: `${ttlSeconds}s`,
        Timeout: '1s',
        DeregisterCriticalServiceAfter: '10s',
        Status: 'passing',
      },
    }),
  });

  if (!regRes.ok) {
    throw new Error(`Consul register failed (${regRes.status}) for ${options.serviceName}`);
  }

  const timer = setInterval(() => {
    void fetch(`${baseUrl}/v1/agent/check/pass/service:${encodeURIComponent(options.instanceId)}`, {
      method: 'PUT',
    }).then(
      (res) => {
        if (!res.ok) {
          options.onHeartbeatError?.(new Error(`Consul heartbeat returned ${res.status}`));
        }
      },
      (err: unknown) => {
        options.onHeartbeatError?.(err instanceof Error ? err : new Error(String(err)));
      },
    );
  }, heartbeatMs);
  timer.unref();

  return {
    instanceId: options.instanceId,
    deregister: async () => {
      clearInterval(timer);
      const res = await fetch(
        `${baseUrl}/v1/agent/service/deregister/${encodeURIComponent(options.instanceId)}`,
        { method: 'PUT' },
      );
      if (!res.ok) {
        throw new Error(`Consul deregister failed (${res.status}) for ${options.instanceId}`);
      }
    },
  };
}

let registeredConsulAddr: string | null = null;

/**
 * Registers the `consul:///<serviceName>` custom resolver in `@grpc/grpc-js`.
 * Verified in Spike S1 using `grpc.experimental.registerResolver`.
 */
export function registerConsulGrpcResolver(consulAddr: string, pollIntervalMs = 500): void {
  const normalized = normalizeConsulBaseUrl(consulAddr);
  if (registeredConsulAddr === normalized) {
    return;
  }
  registeredConsulAddr = normalized;

  class ConsulGrpcResolver implements grpc.experimental.Resolver {
    private readonly serviceName: string;
    private readonly listener: grpc.experimental.ResolverListener;
    private timer: NodeJS.Timeout | null = null;
    private lastKey = '';

    constructor(
      target: grpc.experimental.GrpcUri,
      listener: grpc.experimental.ResolverListener,
      _channelOptions: grpc.ChannelOptions,
    ) {
      this.serviceName = target.path.replace(/^\/+/, '');
      this.listener = listener;
    }

    private async resolveNow(): Promise<void> {
      try {
        const endpoints = await discoverService(normalized, this.serviceName);
        const key = JSON.stringify(endpoints.map((e) => `${e.host}:${e.port}`));
        if (key !== this.lastKey) {
          this.lastKey = key;
          this.listener(
            grpc.experimental.statusOrFromValue(
              endpoints.map((ep) => ({
                addresses: [{ host: ep.host, port: ep.port }],
              })),
            ),
            {},
            null,
            '',
          );
        }
      } catch (err: unknown) {
        this.listener(
          grpc.experimental.statusOrFromError({
            code: grpc.status.UNAVAILABLE,
            details: err instanceof Error ? err.message : String(err),
          }),
          {},
          null,
          '',
        );
      }
    }

    updateResolution(): void {
      void this.resolveNow();
      if (!this.timer) {
        this.timer = setInterval(() => {
          void this.resolveNow();
        }, pollIntervalMs);
        this.timer.unref();
      }
    }

    destroy(): void {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }

    static getDefaultAuthority(target: grpc.experimental.GrpcUri): string {
      return target.path.replace(/^\/+/, '');
    }
  }

  grpc.experimental.registerResolver('consul', ConsulGrpcResolver);
}
