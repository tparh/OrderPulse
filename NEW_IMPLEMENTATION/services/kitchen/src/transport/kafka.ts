import { OrderEventSchema, type OrderEvent } from '@stratum/contracts-ts';
import type { Logger } from '@stratum/logger';
import { createConsumer, type ConsumerHandle } from '@stratum/messaging';
import { getTracer } from '@stratum/telemetry';
import type { KitchenDomainService } from '../domain/kitchenService.js';

// Go: kitchen/kafka_consumer.go:18-89 | Inventory: F45
export async function startKitchenKafkaConsumer(options: {
  brokers: string[];
  service: KitchenDomainService;
  logger: Logger;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}): Promise<ConsumerHandle> {
  return createConsumer({
    brokers: options.brokers,
    groupId: 'kitchen-service-group',
    topics: ['order.paid', 'order.cancelled', 'order.failed'],
    ...(options.maxRetries !== undefined ? { maxRetries: options.maxRetries } : {}),
    ...(options.retryBaseDelayMs !== undefined
      ? { retryBaseDelayMs: options.retryBaseDelayMs }
      : {}),
    handler: async (msg) => {
      const tracer = getTracer('kitchen');
      await tracer.startActiveSpan(`Kafka - consume - ${msg.topic}`, async (span) => {
        try {
          let order: OrderEvent;
          try {
            order = OrderEventSchema.parse(JSON.parse(msg.value));
          } catch (err) {
            options.logger.warn({ err, topic: msg.topic }, 'Error unmarshalling order');
            return;
          }

          if (msg.topic === 'order.cancelled' || msg.topic === 'order.failed') {
            options.logger.info(
              { topic: msg.topic, orderId: order.ID },
              'SAGA kitchen meal preparation cancelled/aborted',
            );
            span.addEvent('saga.kitchen.aborted');
            return;
          }

          if (msg.topic === 'order.paid') {
            const cooked = await options.service.handlePaidOrder(order);
            if (cooked) {
              span.addEvent(`Order Cooked: ${order.ID}`);
            }
            span.addEvent(`order.updated: ${order.ID}`);
          }
        } finally {
          span.end();
        }
      });
    },
    onError: (err, msg) => options.logger.error({ err, topic: msg.topic }, 'Kafka consumer error'),
  });
}
