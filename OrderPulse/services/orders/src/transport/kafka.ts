import { OrderEventSchema, type OrderEvent } from '@stratum/contracts-ts';
import type { Logger } from '@stratum/logger';
import { createConsumer, type ConsumerHandle, type ProducerHandle } from '@stratum/messaging';
import { getTracer } from '@stratum/telemetry';
import type { OrdersDomainService } from '../domain/ordersService.js';

// Go: orders/kafka_consumer.go:22-94 | Inventory: F42
export async function startOrdersKafkaConsumer(options: { brokers: string[]; service: OrdersDomainService; producer: ProducerHandle; logger: Logger }): Promise<ConsumerHandle> {
  return createConsumer({
    brokers: options.brokers, groupId: 'orders-service-group',
    topics: ['order.paid', 'order.cancelled', 'order.failed', 'order.stock_failed', 'order.refunded'],
    handler: async (msg) => {
      const tracer = getTracer('orders');
      await tracer.startActiveSpan(`Kafka - consume - ${msg.topic}`, async (span) => {
        try {
          let order: OrderEvent;
          try { order = OrderEventSchema.parse(JSON.parse(msg.value)); }
          catch (err) { options.logger.warn({ err, topic: msg.topic }, 'failed to unmarshal order'); return; }
          const Status = msg.topic === 'order.refunded' ? 'refunded' : msg.topic === 'order.paid' ? 'paid' : 'cancelled';
          await options.service.updateOrder({ ID: order.ID, customerID: order.customerID, Status, Items: (order.Items ?? []).map((item) => ({ ID: item.ID, Name: item.Name ?? '', Quantity: item.Quantity, PriceID: item.PriceID ?? '', Price: String(item.Price ?? 0) })), PaymentLink: order.PaymentLink ?? '' });
          span.addEvent(`order.${Status}`);
          options.logger.info({ orderId: order.ID, status: Status }, 'SAGA state transitioned');
        } finally { span.end(); }
      });
    },
    onError: (err, msg) => options.logger.error({ err, topic: msg.topic }, 'Kafka consumer error'),
  });
}
