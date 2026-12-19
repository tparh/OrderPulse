import type { ProtoItem, ProtoItemsWithQuantity, ProtoOrder } from '@stratum/contracts-ts';
import type { OrdersStore } from '../infra/db.js';

export class NoItemsError extends Error { constructor() { super('no items in order'); } }
export class NoStockError extends Error { constructor() { super('items not in stock'); } }
export interface StockGateway { checkIfItemIsInStock: (items: ProtoItemsWithQuantity[]) => Promise<{ InStock: boolean; Items: ProtoItem[] }>; close: () => void }

// Node-only improvement (Decision B2): monotonic order state machine prevents
// out-of-order/delayed Kafka events (e.g. order.created after order.cancelled, or
// kitchen UpdateOrder(ready) after refund) from overwriting terminal states.
// Original Go code (orders/store.go) overwrote status unconditionally.
export function canTransitionOrderStatus(current: string, next: string): boolean {
  const cur = current.trim().toLowerCase();
  const nxt = next.trim().toLowerCase();
  if (!nxt) return false;
  if (cur === nxt) return false;
  if (cur === 'refunded' || cur === 'ready') return false;
  if (cur === 'cancelled' || cur === 'failed') return nxt === 'refunded';
  if (cur === 'paid') return ['ready', 'cancelled', 'refunded', 'failed'].includes(nxt);
  if (cur === 'waiting_payment') {
    return ['paid', 'ready', 'cancelled', 'refunded', 'failed'].includes(nxt);
  }
  return true; // pending / empty
}

// Go: orders/service.go:10-79 | Inventory: F30-F33
export class OrdersDomainService {
  constructor(private readonly store: OrdersStore, private readonly stock: StockGateway) {}
  async getOrder(id: string, customerId: string): Promise<ProtoOrder> { return this.store.get(id, customerId); }
  async getCustomerOrders(customerId: string): Promise<ProtoOrder[]> { return customerId === '' || customerId === '*' || customerId === 'all' ? this.store.getAll() : this.store.getByCustomer(customerId); }
  async updateOrder(order: ProtoOrder): Promise<ProtoOrder> {
    const persisted = await this.store.update(order.ID, order);
    return persisted ?? order;
  }
  async validateOrder(items: ProtoItemsWithQuantity[]): Promise<ProtoItem[]> {
    if (items.length === 0) throw new NoItemsError();
    const merged: ProtoItemsWithQuantity[] = [];
    for (const item of items) { const found = merged.find((current) => current.ID === item.ID); if (found) found.Quantity += item.Quantity; else merged.push({ ...item }); }
    const result = await this.stock.checkIfItemIsInStock(merged);
    if (!result.InStock) throw new NoStockError();
    return result.Items;
  }
  async createOrder(customerId: string, items: ProtoItem[]): Promise<ProtoOrder> {
    const order: Omit<ProtoOrder, 'ID'> = { customerID: customerId, Status: 'pending', Items: items, PaymentLink: '' };
    const ID = await this.store.create(order);
    return { ID, ...order };
  }
}
