import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { registerService } from '@stratum/discovery';
import { createLogger } from '@stratum/logger';
import { initTelemetry } from '@stratum/telemetry';
import { loadNotificationConfig, parseHostPort } from './config.js';
import { NotificationDomainService } from './domain/notificationService.js';
import { SmtpEmailSender } from './infra/mailer.js';
import { startNotificationKafkaConsumer } from './transport/kafka.js';

export const SERVICE_NAME = 'notification' as const;

// Go: notification/main.go:14-69 | Inventory: F46
export async function main(): Promise<void> {
  const cfg = loadNotificationConfig();
  const logger = createLogger({ service: SERVICE_NAME, level: cfg.LOG_LEVEL });
  const telemetry = initTelemetry({ serviceName: SERVICE_NAME, jaegerAddr: cfg.JAEGER_ADDR });

  const mailer = new SmtpEmailSender(
    {
      host: cfg.SMTP_HOST,
      port: cfg.SMTP_PORT,
      email: cfg.SMTP_EMAIL,
      password: cfg.SMTP_PASSWORD,
      senderName: cfg.SMTP_SENDER_NAME,
    },
    logger,
  );

  if (mailer.isSmtpEnabled()) {
    logger.info({ host: cfg.SMTP_HOST, port: cfg.SMTP_PORT }, 'Notification service configured with SMTP');
  } else {
    logger.info('Notification service running in Dev Sandbox mode (SMTP disabled, redacted logs)');
  }

  const service = new NotificationDomainService(mailer, logger, cfg.FRONTEND_URL);
  const brokers = cfg.KAFKA_BROKERS.split(',').map((b) => b.trim());
  const consumer = await startNotificationKafkaConsumer({ brokers, service, logger });

  const advertised = parseHostPort(cfg.ADVERTISED_ADDR, 2006);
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
    await consumer.disconnect();
    mailer.close();
    await telemetry.shutdown();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  logger.info('Notification service started, listening for Kafka events');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error('Fatal notification startup error:', err);
    process.exit(1);
  });
}
