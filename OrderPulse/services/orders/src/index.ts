import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadOmsApiPackage } from '@stratum/contracts-ts';
import { registerService } from '@stratum/discovery';
import { startGrpcServer } from '@stratum/grpc-kit';
import { createLogger } from '@stratum/logger';
import { createProducer } from '@stratum/messaging';
import { initTelemetry } from '@stratum/telemetry';
import { loadOrdersConfig, parseHostPort } from './config.js';
import { OrdersDomainService } from './domain/ordersService.js';
import { PostgresOrdersStore } from './infra/db.js';
import { registerOrdersGrpcHandlers } from './transport/grpc.js';
import { startOrdersKafkaConsumer } from './transport/kafka.js';
import { createStockGateway } from './transport/stockClient.js';

export const SERVICE_NAME = 'orders' as const;

// Go: orders/main.go:32-111 | Inventory: F30-F33, F42
export async function main(): Promise<void> {
  const cfg = loadOrdersConfig(); const logger = createLogger({ service: SERVICE_NAME, level: cfg.LOG_LEVEL });
  const telemetry = initTelemetry({ serviceName: SERVICE_NAME, jaegerAddr: cfg.JAEGER_ADDR });
  const store = new PostgresOrdersStore(cfg.DB_URI); await store.init();
  const api = loadOmsApiPackage(); const stock = createStockGateway(api, cfg.CONSUL_ADDR);
  const service = new OrdersDomainService(store, stock); const brokers = cfg.KAFKA_BROKERS.split(',').map((b) => b.trim());
  const producer = await createProducer(brokers);
  const grpcServer = await startGrpcServer({ bindAddress: cfg.GRPC_ADDR, registerServices: (server) => registerOrdersGrpcHandlers(server, api, service, producer) });
  const consumer = await startOrdersKafkaConsumer({ brokers, service, producer, logger });
  const advertised = parseHostPort(cfg.ADVERTISED_ADDR, grpcServer.port);
  const registration = await registerService({ consulAddr: cfg.CONSUL_ADDR, instanceId: `${SERVICE_NAME}-${randomUUID().slice(0, 8)}`, serviceName: SERVICE_NAME, host: advertised.host, port: advertised.port, onHeartbeatError: (err) => logger.error({ err }, 'Consul heartbeat error') });
  let stopping = false;
  const shutdown = async () => { if (stopping) return; stopping = true; await registration.deregister().catch(() => undefined); await grpcServer.shutdown(); await consumer.disconnect(); await producer.disconnect(); stock.close(); await store.close(); await telemetry.shutdown(); process.exit(0); };
  process.on('SIGTERM', () => void shutdown()); process.on('SIGINT', () => void shutdown());
  logger.info({ port: cfg.GRPC_ADDR }, 'Orders service started');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((err: unknown) => { console.error('Fatal orders startup error:', err); process.exit(1); });
