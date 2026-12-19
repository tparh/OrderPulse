import {
  OrderEventSchema,
  type OmsApiPackage,
  type OrderEvent,
  type ProtoOrder,
} from '@stratum/contracts-ts';
import { createConsulGrpcClient, withDeadline } from '@stratum/grpc-kit';
import type { Logger } from '@stratum/logger';
import { createConsumer, type ConsumerHandle, type ProducerHandle } from '@stratum/messaging';
import { getTracer } from '@stratum/telemetry';
import type { StockDomainService } from '../domain/stockService.js';

export interface OrdersLookupClient {
  getOrder: (orderId: string, customerId: string) => Promise<ProtoOrder>;
  close: () => void;
}

export function createOrdersLookupClient(
  api: OmsApiPackage,
  consulAddr: string,
): OrdersLookupClient {
  const client = createConsulGrpcClient(api.OrderService, 'orders', consulAddr) as unknown as {
    GetOrder: (
      req: { OrderID: string; CustomerID: string },
      opts: ReturnType<typeof withDeadline>,
      cb: (err: Error | null, res: ProtoOrder) => void,
    ) => void;
    close: () => void;
  };

  return {
    getOrder: (orderId, customerId) =>
      new Promise((resolve, reject) => {
        client.GetOrder(
          { OrderID: orderId, CustomerID: customerId },
          withDeadline(5000),
          (err, res) => {
            if (err) return reject(err);
            resolve(res);
          },
        );
      }),
    close: () => client.close(),
  };
}

/**
 * Starts the Kafka consumer for `stock-service-group`.
 * // Go: stock/kafka_consumer.go:27-116 | Inventory: F44
 */
export async function startStockKafkaConsumer(options: {
  brokers: string[];
  service: StockDomainService;
  producer: ProducerHandle;
  ordersClient: OrdersLookupClient;
  logger: Logger;
}): Promise<ConsumerHandle> {
  const { brokers, service, producer, ordersClient, logger } = options;

  return createConsumer({
    brokers,
    groupId: 'stock-service-group',
    topics: ['order.paid', 'order.cancelled', 'order.failed'],
    handler: async (msg) => {
      const tracer = getTracer('stock');
      await tracer.startActiveSpan(`Kafka - consume - ${msg.topic}`, async (span) => {
        try {
          let order: OrderEvent;
          try {
            order = OrderEventSchema.parse(JSON.parse(msg.value));
          } catch (err) {
            logger.warn({ err, topic: msg.topic }, 'failed to unmarshal order');
            return;
          }

          if (msg.topic === 'order.cancelled' || msg.topic === 'order.failed') {
            // Go: stock/kafka_consumer.go:53-70
            let items = order.Items ?? [];
            if (items.length === 0) {
              try {
                const fullOrder = await ordersClient.getOrder(order.ID, order.customerID);
                items = fullOrder.Items ?? [];
              } catch (err) {
                logger.warn({ err, orderId: order.ID }, 'GetOrder fallback failed on compensation');
              }
            }
            if (items.length > 0) {
              await service.incrementItems(items).catch((err: unknown) => {
                logger.error(
                  { err, orderId: order.ID },
                  'Failed to increment stock on compensation',
                );
              });
            }
            return;
          }

          if (msg.topic === 'order.paid') {
            // Go: stock/kafka_consumer.go:72-110
            if (order.Status !== 'paid') {
              return;
            }
            let items = order.Items ?? [];
            if (items.length === 0) {
              // Throw on GetOrder error so messaging wrapper handles x-retry-count / dlq.main
              const fullOrder = await ordersClient.getOrder(order.ID, order.customerID);
              items = fullOrder.Items ?? [];
            }

            try {
              await service.decrementItems(items);
              logger.info({ orderId: order.ID }, 'Stock decremented for order');
            } catch (err) {
              logger.error(
                { err, orderId: order.ID },
                'Failed to decrement stock; emitting failure events',
              );
              const payload = { ...order, Items: items };
              // Go ignores publish failures here and commits the source event.
              // Preserve that behaviour; retrying could double-decrement stock.
              await producer
                .publish('order.stock_failed', order.ID, payload)
                .catch((publishErr: unknown) =>
                  logger.error(
                    { err: publishErr, orderId: order.ID },
                    'Failed to publish order.stock_failed',
                  ),
                );
              await producer
                .publish('order.failed', order.ID, payload)
                .catch((publishErr: unknown) =>
                  logger.error(
                    { err: publishErr, orderId: order.ID },
                    'Failed to publish order.failed',
                  ),
                );
            }
          }
        } finally {
          span.end();
        }
      });
    },
    onError: (err, msg) => {
      logger.error({ err, topic: msg.topic }, 'Kafka consumer error');
    },
  });
}
