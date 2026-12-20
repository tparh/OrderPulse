import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadOmsApiPackage } from '@stratum/contracts-ts';
import { registerService } from '@stratum/discovery';
import { startGrpcServer } from '@stratum/grpc-kit';
import { createLogger } from '@stratum/logger';
import { createProducer } from '@stratum/messaging';
import { initTelemetry } from '@stratum/telemetry';
import { loadPaymentsConfig, parseHostPort } from './config.js';
import { PaymentsDomainService } from './domain/paymentsService.js';
import {
  InmemPaymentProcessor,
  RazorpayPaymentProcessor,
  type PaymentProcessor,
} from './domain/processor.js';
import { PostgresPaymentStore } from './infra/db.js';
import { createPaymentsHttpApp, startPaymentsHttpServer } from './transport/http.js';
import { startPaymentsKafkaConsumer } from './transport/kafka.js';
import { createOrdersGateway } from './transport/ordersClient.js';

export const SERVICE_NAME = 'payment' as const;

// Go: payments/main.go:28-155 | Inventory: F28, F29, F43
export async function main(): Promise<void> {
  const cfg = loadPaymentsConfig();
  const logger = createLogger({ service: SERVICE_NAME, level: cfg.LOG_LEVEL });
  const telemetry = initTelemetry({ serviceName: SERVICE_NAME, jaegerAddr: cfg.JAEGER_ADDR });

  const store = new PostgresPaymentStore(cfg.DB_URI);
  await store.init();

  const paymentProcessor: PaymentProcessor = cfg.ENABLE_PAYMENT_MOCK
    ? new InmemPaymentProcessor()
    : new RazorpayPaymentProcessor({
        keyID: cfg.RAZORPAY_KEY_ID,
        keySecret: cfg.RAZORPAY_KEY_SECRET,
        itemPricesJSON: cfg.RAZORPAY_ITEM_PRICES,
        gatewayHTTPAddr: cfg.GATEWAY_HTTP_ADDRESS,
        logger,
      });

  const api = loadOmsApiPackage();
  const ordersGateway = createOrdersGateway(api, cfg.CONSUL_ADDR);
  const service = new PaymentsDomainService(paymentProcessor, ordersGateway);

  const brokers = cfg.KAFKA_BROKERS.split(',').map((b) => b.trim());
  const producer = await createProducer(brokers);

  const httpBind = parseHostPort(cfg.HTTP_ADDR, 8081);
  const httpApp = createPaymentsHttpApp({
    producer,
    store,
    logger,
    webhookSecret: cfg.RAZORPAY_WEBHOOK_SECRET,
    keyID: cfg.RAZORPAY_KEY_ID,
    keySecret: cfg.RAZORPAY_KEY_SECRET,
    mockMode: cfg.ENABLE_PAYMENT_MOCK,
  });
  const httpServer = await startPaymentsHttpServer(httpApp, httpBind.host, httpBind.port);

  const grpcServer = await startGrpcServer({
    bindAddress: cfg.GRPC_ADDRESS,
    registerServices: () => undefined,
  });

  const consumer = await startPaymentsKafkaConsumer({ brokers, service, producer, logger });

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
    await httpServer.close().catch(() => undefined);
    await consumer.disconnect();
    await producer.disconnect();
    ordersGateway.close();
    await store.close();
    await telemetry.shutdown();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  logger.info(
    {
      httpAddr: cfg.HTTP_ADDR,
      grpcAddr: cfg.GRPC_ADDRESS,
      mockMode: cfg.ENABLE_PAYMENT_MOCK,
    },
    'Payments service started',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error('Fatal payments startup error:', err);
    process.exit(1);
  });
}
