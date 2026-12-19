import { OrderEventSchema, type OrderEvent } from '@stratum/contracts-ts';
import type { Logger } from '@stratum/logger';
import {
  DEFAULT_MAX_RETRIES,
  createConsumer,
  parseRetryCount,
  type ConsumerHandle,
  type ProducerHandle,
} from '@stratum/messaging';
import { getTracer } from '@stratum/telemetry';
import type { PaymentsDomainService } from '../domain/paymentsService.js';

function serializeOrderForGoKafka(order: OrderEvent): Record<string, unknown> {
  return {
    ...order,
    ...(order.Items
      ? {
          Items: order.Items.map((item) => ({
            ...item,
            ...(item.Price !== undefined ? { Price: Number(item.Price) } : {}),
          })),
        }
      : {}),
  };
}

// Go: payments/kafka_consumer.go:18-108 | Inventory: F43
export async function startPaymentsKafkaConsumer(options: {
  brokers: string[];
  service: PaymentsDomainService;
  producer: ProducerHandle;
  logger: Logger;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}): Promise<ConsumerHandle> {
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;

  return createConsumer({
    brokers: options.brokers,
    groupId: 'payments-service-group',
    topics: ['order.created', 'order.cancelled', 'order.failed', 'order.stock_failed'],
    maxRetries,
    retryBaseDelayMs: options.retryBaseDelayMs ?? 1000,
    handler: async (msg) => {
      const tracer = getTracer('payment');
      await tracer.startActiveSpan(`Kafka - consume - ${msg.topic}`, async (span) => {
        try {
          let order: OrderEvent;
          try {
            order = OrderEventSchema.parse(JSON.parse(msg.value));
          } catch (err) {
            options.logger.warn({ err, topic: msg.topic }, 'failed to unmarshal order');
            return;
          }

          if (
            msg.topic === 'order.cancelled' ||
            msg.topic === 'order.failed' ||
            msg.topic === 'order.stock_failed'
          ) {
            options.logger.info(
              { topic: msg.topic, orderId: order.ID },
              'SAGA executing payment compensation (refund)',
            );
            try {
              await options.service.refundPayment(order);
              options.logger.info({ orderId: order.ID }, 'SAGA payment refund succeeded');
              await options.producer.publish(
                'order.refunded',
                order.ID,
                serializeOrderForGoKafka(order),
              );
            } catch (err) {
              options.logger.error(
                { err, orderId: order.ID },
                'SAGA compensation failed to process refund',
              );
            }
            span.addEvent('saga.payment.refunded');
            return;
          }

          if (msg.topic === 'order.created') {
            try {
              const paymentLink = await options.service.createPayment(order);
              span.addEvent(`payment.created: ${paymentLink}`);
              options.logger.info({ orderId: order.ID, paymentLink }, 'Payment link created');
            } catch (err) {
              options.logger.error({ err, orderId: order.ID }, 'failed to create payment');
              const retryCount = parseRetryCount(msg.headers);
              if (retryCount >= maxRetries) {
                options.logger.warn(
                  { orderId: order.ID, retryCount },
                  'SAGA payment retries exhausted; emitting order.failed',
                );
                await options.producer.publish(
                  'order.failed',
                  order.ID,
                  serializeOrderForGoKafka(order),
                );
              }
              throw err;
            }
          }
        } finally {
          span.end();
        }
      });
    },
    onError: (err, msg) => options.logger.error({ err, topic: msg.topic }, 'Kafka consumer error'),
  });
}
