import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadOmsApiPackage } from '@stratum/contracts-ts';
import { registerService } from '@stratum/discovery';
import { startGrpcServer } from '@stratum/grpc-kit';
import { createLogger } from '@stratum/logger';
import { initTelemetry } from '@stratum/telemetry';
import { loadKitchenConfig, parseHostPort } from './config.js';
import { KitchenDomainService } from './domain/kitchenService.js';
import { startKitchenKafkaConsumer } from './transport/kafka.js';
import { createOrdersGateway } from './transport/ordersClient.js';

export const SERVICE_NAME = 'kitchen' as const;

// Go: kitchen/main.go:22-104 | Inventory: F45
export async function main(): Promise<void> {
  const cfg = loadKitchenConfig();
  const logger = createLogger({ service: SERVICE_NAME, level: cfg.LOG_LEVEL });
  const telemetry = initTelemetry({ serviceName: SERVICE_NAME, jaegerAddr: cfg.JAEGER_ADDR });

  const api = loadOmsApiPackage();
  const ordersGateway = createOrdersGateway(api, cfg.CONSUL_ADDR);
  const service = new KitchenDomainService(ordersGateway, logger, cfg.COOK_DELAY_MS);

  const grpcServer = await startGrpcServer({
    bindAddress: cfg.GRPC_ADDR,
    registerServices: () => undefined,
  });

  const brokers = cfg.KAFKA_BROKERS.split(',').map((b) => b.trim());
  const consumer = await startKitchenKafkaConsumer({ brokers, service, logger });

  const advertised = parseHostPort(cfg.ADVERTISED_ADDR, grpcServer.port);
  const registration = await registerService({
    consulAddr: cfg.CONSUL_ADDR,
    instanceId: `${SERVICE_NAME}-${randomUUID().slice(0, 8)}`,
    serviceName: SERVICE_NAME,
    host: advertised.host,
    port: advertised.port,
    onHeartbeatError: (err) => logger.error({ err }, 'Consul heartbeat error'),
  });

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await registration.deregister().catch(() => undefined);
    await grpcServer.shutdown();
    await consumer.disconnect();
    ordersGateway.close();
    await telemetry.shutdown();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  logger.info({ grpcAddr: cfg.GRPC_ADDR, cookDelayMs: cfg.COOK_DELAY_MS }, 'Kitchen service started');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error('Fatal kitchen startup error:', err);
    process.exit(1);
  });
}
