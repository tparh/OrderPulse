import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  getOmsProtoPath,
  KAFKA_TOPICS,
  loadOmsApiPackage,
  OrderEventSchema,
} from '../src/index.js';

describe('@stratum/contracts-ts', () => {
  it('loads frozen oms.proto and exposes all 4 gRPC services', () => {
    const protoPath = getOmsProtoPath();
    expect(fs.existsSync(protoPath)).toBe(true);
    const api = loadOmsApiPackage(protoPath);
    expect(api.OrderService).toBeDefined();
    expect(api.StockService).toBeDefined();
    expect(api.UserService).toBeDefined();
    expect(api.CartService).toBeDefined();
  });

  it('defines all 9 Kafka topics and validates OrderEventSchema', () => {
    expect(KAFKA_TOPICS).toHaveLength(9);
    const parsed = OrderEventSchema.parse({
      ID: '1',
      customerID: 'u@stratum.local',
      Status: 'pending',
      Items: [{ ID: '1', Name: 'Cheese Burger', Quantity: 1, PriceID: 'p1' }],
    });
    expect(parsed.ID).toBe('1');
  });
});
