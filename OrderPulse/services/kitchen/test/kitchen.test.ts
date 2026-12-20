import { createLogger } from '@stratum/logger';
import type { ConsumerOptions, KafkaMessageContext } from '@stratum/messaging';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const captured = {
  options: undefined as ConsumerOptions | undefined,
};

vi.mock('@stratum/messaging', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stratum/messaging')>();
  return {
    ...actual,
    createConsumer: vi.fn(async (opts: ConsumerOptions) => {
      captured.options = opts;
      return { disconnect: async () => undefined };
    }),
  };
});

import { loadKitchenConfig, parseHostPort } from '../src/config.js';
import { KitchenDomainService } from '../src/domain/kitchenService.js';
import { startKitchenKafkaConsumer } from '../src/transport/kafka.js';

const testLogger = createLogger({ service: 'kitchen', level: 'silent' });

function makeMsg(topic: string, value: string): KafkaMessageContext {
  return {
    topic,
    partition: 0,
    offset: '0',
    key: '1',
    value,
    headers: {},
  };
}

describe('kitchen config', () => {
  it('applies Go-matching defaults including 5s cook delay and port 2003', () => {
    const cfg = loadKitchenConfig({});
    expect(cfg.GRPC_ADDR).toBe('0.0.0.0:2003');
    expect(cfg.ADVERTISED_ADDR).toBe('localhost:2003');
    expect(cfg.COOK_DELAY_MS).toBe(5000);
    expect(parseHostPort(':2003')).toEqual({ host: '0.0.0.0', port: 2003 });
  });
});

describe('kitchen domain service', () => {
  it('cooks paid orders and transitions status to ready', async () => {
    const updateOrder = vi.fn().mockResolvedValue(undefined);
    const service = new KitchenDomainService({ updateOrder }, testLogger, 0);

    const result = await service.handlePaidOrder({
      ID: 'ord-1',
      customerID: 'cust-1',
      Status: 'paid',
    });

    expect(result).toBe(true);
    expect(updateOrder).toHaveBeenCalledWith({
      ID: 'ord-1',
      customerID: 'cust-1',
      Status: 'ready',
    });
  });

  it('ignores non-paid order events', async () => {
    const updateOrder = vi.fn().mockResolvedValue(undefined);
    const service = new KitchenDomainService({ updateOrder }, testLogger, 0);

    const result = await service.handlePaidOrder({
      ID: 'ord-2',
      customerID: 'cust-2',
      Status: 'pending',
    });

    expect(result).toBe(false);
    expect(updateOrder).not.toHaveBeenCalled();
  });

  it('propagates UpdateOrder errors so Kafka retry/DLQ can handle them', async () => {
    const updateOrder = vi.fn().mockRejectedValue(new Error('orders unavailable'));
    const service = new KitchenDomainService({ updateOrder }, testLogger, 0);

    await expect(
      service.handlePaidOrder({
        ID: 'ord-3',
        customerID: 'cust-3',
        Status: 'paid',
      }),
    ).rejects.toThrow('orders unavailable');
  });
});

describe('kitchen Kafka consumer', () => {
  beforeEach(() => {
    captured.options = undefined;
  });

  it('subscribes to kitchen-service-group topics and handles paid/cancel/failed/invalid JSON', async () => {
    const updateOrder = vi.fn().mockResolvedValue(undefined);
    const service = new KitchenDomainService({ updateOrder }, testLogger, 0);

    await startKitchenKafkaConsumer({
      brokers: ['localhost:9092'],
      service,
      logger: testLogger,
    });

    const opts = captured.options;
    expect(opts?.groupId).toBe('kitchen-service-group');
    expect(opts?.topics).toEqual(['order.paid', 'order.cancelled', 'order.failed']);

    // Invalid JSON is swallowed and committed
    await expect(opts!.handler(makeMsg('order.paid', '{bad'))).resolves.toBeUndefined();
    expect(updateOrder).not.toHaveBeenCalled();

    // Cancelled / failed abort without calling UpdateOrder
    await opts!.handler(
      makeMsg(
        'order.cancelled',
        JSON.stringify({ ID: 'ord-10', customerID: 'c1', Status: 'cancelled' }),
      ),
    );
    await opts!.handler(
      makeMsg('order.failed', JSON.stringify({ ID: 'ord-11', customerID: 'c1', Status: 'failed' })),
    );
    expect(updateOrder).not.toHaveBeenCalled();

    // Paid triggers UpdateOrder(ready)
    await opts!.handler(
      makeMsg('order.paid', JSON.stringify({ ID: 'ord-12', customerID: 'c1', Status: 'paid' })),
    );
    expect(updateOrder).toHaveBeenCalledTimes(1);
    expect(updateOrder).toHaveBeenCalledWith({
      ID: 'ord-12',
      customerID: 'c1',
      Status: 'ready',
    });
  });
});
