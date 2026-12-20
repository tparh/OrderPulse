import type { Logger } from '@stratum/logger';
import { createConsumer, type ConsumerHandle } from '@stratum/messaging';
import { getTracer } from '@stratum/telemetry';
import type { NotificationDomainService } from '../domain/notificationService.js';

// Go: notification/kafka_consumer.go:29-145 | Inventory: F46
export async function startNotificationKafkaConsumer(options: {
  brokers: string[];
  service: NotificationDomainService;
  logger: Logger;
}): Promise<ConsumerHandle> {
  return createConsumer({
    brokers: options.brokers,
    groupId: 'notification-service-group',
    topics: ['order.created', 'user.registered', 'user.otp_requested'],
    handler: async (msg) => {
      const tracer = getTracer('notification');
      await tracer.startActiveSpan(`Kafka - consume - ${msg.topic}`, async (span) => {
        try {
          await options.service.handleMessage(msg.topic, msg.value);
          span.addEvent(`notification.handled.${msg.topic}`);
        } finally {
          span.end();
        }
      });
    },
    onError: (err, msg) => options.logger.error({ err, topic: msg.topic }, 'Kafka consumer error'),
  });
}
