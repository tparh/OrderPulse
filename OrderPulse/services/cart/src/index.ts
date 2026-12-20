import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadOmsApiPackage } from '@stratum/contracts-ts';
import { registerService } from '@stratum/discovery';
import { startGrpcServer } from '@stratum/grpc-kit';
import { createLogger } from '@stratum/logger';
import { initTelemetry } from '@stratum/telemetry';
import { loadCartConfig, parseHostPort } from './config.js';
import { RedisCartStore } from './store.js';
import { registerCartGrpcHandlers } from './transport.js';

export const SERVICE_NAME = 'cart' as const;
export async function main(): Promise<void> {
  const cfg = loadCartConfig();
  const logger = createLogger({ service: SERVICE_NAME, level: cfg.LOG_LEVEL });
  const telemetry = initTelemetry({ serviceName: SERVICE_NAME, jaegerAddr: cfg.JAEGER_ADDR });
  const store = new RedisCartStore(cfg.REDIS_ADDR);
  await store.connect();
  const api = loadOmsApiPackage();
  const grpcServer = await startGrpcServer({
    bindAddress: cfg.GRPC_ADDR,
    registerServices: (server) => registerCartGrpcHandlers(server, api, store),
  });
  const advertised = parseHostPort(cfg.ADVERTISED_ADDR, grpcServer.port);
  const registration = await registerService({
    consulAddr: cfg.CONSUL_ADDR,
    instanceId: `${SERVICE_NAME}-${randomUUID().slice(0, 8)}`,
    serviceName: SERVICE_NAME,
    host: advertised.host,
    port: advertised.port,
    onHeartbeatError: (err) => logger.error({ err }, 'Consul heartbeat error'),
  });
  const shutdown = async () => {
    await registration.deregister().catch(() => undefined);
    await grpcServer.shutdown();
    await store.close();
    await telemetry.shutdown();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
  logger.info({ port: cfg.GRPC_ADDR }, 'Cart service started');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((err: unknown) => {
    console.error('Fatal cart startup error:', err);
    process.exit(1);
  });
