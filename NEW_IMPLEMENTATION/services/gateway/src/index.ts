import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { KAFKA_TOPICS, loadOmsApiPackage } from '@stratum/contracts-ts';
import { registerService } from '@stratum/discovery';
import { createLogger } from '@stratum/logger';
import { createProducer, ensureTopics } from '@stratum/messaging';
import { initTelemetry } from '@stratum/telemetry';
import { loadGatewayConfig, parseHostPort } from './config.js';
import { PostgresGatewayStore } from './infra/db.js';
import { IoRedisGatewayClient } from './infra/redis.js';
import { createGatewayGrpcClients } from './transport/grpcClients.js';
import { createGatewayHttpApp, startGatewayHttpServer } from './transport/http.js';

export const SERVICE_NAME = 'gateway' as const;

// Go: gateway/main.go:24-138 | Inventory: F01-F27
export async function main(): Promise<void> {
  const cfg = loadGatewayConfig();
  const logger = createLogger({ service: SERVICE_NAME, level: cfg.LOG_LEVEL });
  const telemetry = initTelemetry({ serviceName: SERVICE_NAME, jaegerAddr: cfg.JAEGER_ADDR });

  const store = new PostgresGatewayStore(cfg.DB_URI);
  await store.init();

  const redis = new IoRedisGatewayClient(cfg.REDIS_ADDR);

  const brokers = cfg.KAFKA_BROKERS.split(',').map((b) => b.trim());
  await ensureTopics(brokers, KAFKA_TOPICS).catch((err: unknown) => {
    logger.warn({ err }, 'ensureTopics warning (topics may already exist)');
  });
  const producer = await createProducer(brokers);

  const api = loadOmsApiPackage();
  const grpcClients = createGatewayGrpcClients(api, cfg.CONSUL_ADDR);

  const app = createGatewayHttpApp({
    ordersGateway: grpcClients.orders,
    stockGateway: grpcClients.stock,
    cartGateway: grpcClients.cart,
    store,
    redis,
    producer,
    logger,
    publicURL: cfg.GATEWAY_HTTP_ADDRESS,
    paymentsHttpAddr: cfg.PAYMENTS_HTTP_ADDR,
    jwtSecret: cfg.JWT_SECRET_KEY,
    adminEmail: cfg.ADMIN_EMAIL,
    googleClientId: cfg.GOOGLE_CLIENT_ID,
    googleClientSecret: cfg.GOOGLE_CLIENT_SECRET,
    googleRedirectUrl: cfg.GOOGLE_REDIRECT_URL,
    frontendUrl: cfg.FRONTEND_URL,
    enableDevSandbox: cfg.ENABLE_DEV_SANDBOX,
  });

  const bind = parseHostPort(cfg.HTTP_ADDR, 8080);
  const httpServer = await startGatewayHttpServer(app, bind.host, bind.port);

  const advertised = parseHostPort(cfg.ADVERTISED_ADDR, bind.port);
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
    await httpServer.close().catch(() => undefined);
    await producer.disconnect();
    grpcClients.close();
    await redis.close().catch(() => undefined);
    await store.close();
    await telemetry.shutdown();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  logger.info(
    { httpAddr: cfg.HTTP_ADDR, devSandbox: cfg.ENABLE_DEV_SANDBOX },
    'Gateway service started',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error('Fatal gateway startup error:', err);
    process.exit(1);
  });
}
