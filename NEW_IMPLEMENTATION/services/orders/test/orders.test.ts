import { describe, expect, it } from 'vitest';
import type { ProtoItem, ProtoOrder } from '@stratum/contracts-ts';
import { NoItemsError, NoStockError, OrdersDomainService, type StockGateway } from '../src/domain/ordersService.js';
import type { OrdersStore } from '../src/infra/db.js';

const item: ProtoItem = { ID: '1', Name: 'Burger', Quantity: 1, PriceID: 'price-1', Price: '19900' };
function store(): OrdersStore {
  const orders: ProtoOrder[] = [];
  return { init: async () => {}, create: async (order) => { const ID = String(orders.length + 1); orders.push({ ID, ...order }); return ID; }, get: async (id, customer) => { const order = orders.find((o) => o.ID === id && (customer === '' || customer === '*' || customer === 'admin' || o.customerID === customer)); if (!order) throw new Error('sql: no rows in result set'); return order; }, getByCustomer: async (customer) => orders.filter((o) => o.customerID === customer).reverse(), getAll: async () => [...orders].reverse(), update: async (id, next) => { const order = orders.find((o) => o.ID === id); if (order) { if (next.Status) order.Status = next.Status; if (next.PaymentLink) order.PaymentLink = next.PaymentLink; } }, close: async () => {} };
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
});
