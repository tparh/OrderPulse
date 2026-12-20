import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadOmsApiPackage } from '@stratum/contracts-ts';
import { registerService } from '@stratum/discovery';
import { startGrpcServer } from '@stratum/grpc-kit';
import { createLogger } from '@stratum/logger';
import { createProducer } from '@stratum/messaging';
import { initTelemetry } from '@stratum/telemetry';
import { loadStockConfig, parseHostPort } from './config.js';
import { StockDomainService } from './domain/stockService.js';
import { PostgresStockStore } from './infra/db.js';
import { registerStockGrpcHandlers } from './transport/grpc.js';
import { createOrdersLookupClient, startStockKafkaConsumer } from './transport/kafka.js';

export const SERVICE_NAME = 'stock' as const;

/**
 * Stock service entrypoint following Section 6.3 startup/shutdown order.
 * // Go: stock/main.go:32-111 | Inventory: F34-F37, F44
 */
export async function main(): Promise<void> {
  const cfg = loadStockConfig();
  const logger = createLogger({ service: SERVICE_NAME, level: cfg.LOG_LEVEL });
  const telemetry = initTelemetry({ serviceName: SERVICE_NAME, jaegerAddr: cfg.JAEGER_ADDR });

  const store = new PostgresStockStore(cfg.DB_URI);
  await store.init();
  const domainService = new StockDomainService(store);

  const brokers = cfg.KAFKA_BROKERS.split(',').map((b) => b.trim());
  const producer = await createProducer(brokers);

  const api = loadOmsApiPackage();
  const grpcServer = await startGrpcServer({
    bindAddress: cfg.GRPC_ADDR,
    registerServices: (server) => registerStockGrpcHandlers(server, api, domainService),
  });

  const ordersClient = createOrdersLookupClient(api, cfg.CONSUL_ADDR);
  const consumer = await startStockKafkaConsumer({
    brokers,
    service: domainService,
    producer,
    ordersClient,
    logger,
  });

  const advertised = parseHostPort(cfg.ADVERTISED_ADDR, grpcServer.port);
  const instanceId = `${SERVICE_NAME}-${randomUUID().slice(0, 8)}`;
  const registration = await registerService({
    consulAddr: cfg.CONSUL_ADDR,
    instanceId,
    serviceName: SERVICE_NAME,
    host: advertised.host,
    port: advertised.port,
    onHeartbeatError: (err) => logger.error({ err }, 'Consul heartbeat error'),
  });

  logger.info({ port: cfg.GRPC_ADDR, instanceId }, 'Stock service started');

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down stock service...');
    const forceTimer = setTimeout(() => process.exit(1), 10000);
    forceTimer.unref();

    await registration
      .deregister()
      .catch((err: unknown) => logger.warn({ err }, 'Consul deregister failed'));
    await grpcServer.shutdown();
    ordersClient.close();
    await consumer.disconnect();
    await producer.disconnect();
    await store.close();
    await telemetry.shutdown();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error('Fatal stock startup error:', err);
    process.exit(1);
  });
}
