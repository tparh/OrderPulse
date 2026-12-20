import { describe, expect, it } from 'vitest';
import type { ProtoItem, ProtoOrder } from '@stratum/contracts-ts';
import {
  NoItemsError,
  NoStockError,
  OrdersDomainService,
  canTransitionOrderStatus,
  type StockGateway,
} from '../src/domain/ordersService.js';
import type { OrdersStore } from '../src/infra/db.js';

const item: ProtoItem = { ID: '1', Name: 'Burger', Quantity: 1, PriceID: 'price-1', Price: '19900' };
function store(): OrdersStore {
  const orders: ProtoOrder[] = [];
  return {
    init: async () => {},
    create: async (order) => {
      const ID = String(orders.length + 1);
      orders.push({ ID, ...order });
      return ID;
    },
    get: async (id, customer) => {
      const order = orders.find(
        (o) => o.ID === id && (customer === '' || customer === '*' || customer === 'admin' || o.customerID === customer),
      );
      if (!order) throw new Error('sql: no rows in result set');
      return order;
    },
    getByCustomer: async (customer) => orders.filter((o) => o.customerID === customer).reverse(),
    getAll: async () => [...orders].reverse(),
    update: async (id, next) => {
      const order = orders.find((o) => o.ID === id);
      if (!order) return null;
      const cur = order.Status.toLowerCase();
      if (next.PaymentLink && ['pending', 'waiting_payment', ''].includes(cur)) {
        order.PaymentLink = next.PaymentLink;
      }
      if (next.Status && canTransitionOrderStatus(order.Status, next.Status)) {
        order.Status = next.Status;
      }
      return { ...order };
    },
    close: async () => {},
  };
}
const gateway = (result: { InStock: boolean; Items: ProtoItem[] }): StockGateway => ({ checkIfItemIsInStock: async () => result, close: () => {} });

describe('orders domain', () => {
  it('merges duplicate quantities before stock validation and creates pending orders', async () => {
    let requested = [] as { ID: string; Quantity: number }[];
    const stock: StockGateway = { checkIfItemIsInStock: async (items) => { requested = items; return { InStock: true, Items: [item] }; }, close: () => {} };
    const service = new OrdersDomainService(store(), stock);
    const items = await service.validateOrder([{ ID: '1', Quantity: 1 }, { ID: '1', Quantity: 2 }]);
    expect(requested).toEqual([{ ID: '1', Quantity: 3 }]);
    await expect(service.createOrder('customer', items)).resolves.toMatchObject({ ID: '1', Status: 'pending', PaymentLink: '' });
  });
  it('preserves failed-precondition domain cases', async () => {
    const service = new OrdersDomainService(store(), gateway({ InStock: false, Items: [] }));
    await expect(service.validateOrder([])).rejects.toBeInstanceOf(NoItemsError);
    await expect(service.validateOrder([{ ID: '1', Quantity: 1 }])).rejects.toBeInstanceOf(NoStockError);
  });

  it('allows normal lifecycle and blocks out-of-order Kafka regressions (Decision B2)', async () => {
    const service = new OrdersDomainService(store(), gateway({ InStock: true, Items: [item] }));

    // Normal happy path: pending -> waiting_payment -> paid -> ready
    const o1 = await service.createOrder('c1', [item]);
    await expect(
      service.updateOrder({ ...o1, Status: 'waiting_payment', PaymentLink: '/pay/1' }),
    ).resolves.toMatchObject({ Status: 'waiting_payment', PaymentLink: '/pay/1' });
    await expect(service.updateOrder({ ...o1, Status: 'paid' })).resolves.toMatchObject({
      Status: 'paid',
      PaymentLink: '/pay/1',
    });
    // Delayed order.created must not regress paid -> waiting_payment or overwrite payment_link
    await expect(
      service.updateOrder({ ...o1, Status: 'waiting_payment', PaymentLink: '/stale' }),
    ).resolves.toMatchObject({ Status: 'paid', PaymentLink: '/pay/1' });
    await expect(service.updateOrder({ ...o1, Status: 'ready' })).resolves.toMatchObject({
      Status: 'ready',
    });
    // Terminal ready blocks late cancellation/refund
    await expect(service.updateOrder({ ...o1, Status: 'cancelled' })).resolves.toMatchObject({
      Status: 'ready',
    });

    // Out-of-order P10 chaos race: order.cancelled -> order.refunded -> delayed order.created
    const o2 = await service.createOrder('c2', [item]);
    await expect(service.updateOrder({ ...o2, Status: 'cancelled' })).resolves.toMatchObject({
      Status: 'cancelled',
    });
    // Delayed order.created while cancelled must not overwrite status OR payment_link
    await expect(
      service.updateOrder({ ...o2, Status: 'waiting_payment', PaymentLink: '/pay/2' }),
    ).resolves.toMatchObject({ Status: 'cancelled', PaymentLink: '' });
    // Compensation step cancelled -> refunded is allowed
    await expect(service.updateOrder({ ...o2, Status: 'refunded' })).resolves.toMatchObject({
      Status: 'refunded',
    });
    // Delayed events after refunded are all blocked
    await expect(
      service.updateOrder({ ...o2, Status: 'waiting_payment', PaymentLink: '/pay/2-late' }),
    ).resolves.toMatchObject({ Status: 'refunded', PaymentLink: '' });
    await expect(service.updateOrder({ ...o2, Status: 'paid' })).resolves.toMatchObject({
      Status: 'refunded',
    });
    await expect(service.updateOrder({ ...o2, Status: 'ready' })).resolves.toMatchObject({
      Status: 'refunded',
    });
    await expect(service.updateOrder({ ...o2, Status: 'cancelled' })).resolves.toMatchObject({
      Status: 'refunded',
    });
  });
});
