import { Redis } from 'ioredis';
import type { ProtoCart, ProtoCartItem } from '@stratum/contracts-ts';
export class RedisCartStore {
  private readonly client: Redis;
  constructor(addr: string) {
    const [host, port = '6379'] = addr.split(':');
    this.client = new Redis({ host, port: Number(port), lazyConnect: true });
  }
  async connect() {
    await this.client.connect();
  }
  async get(customerID: string): Promise<ProtoCart | null> {
    const v = await this.client.get(customerID);
    return v ? (JSON.parse(v) as ProtoCart) : null;
  }
  async save(cart: ProtoCart) {
    await this.client.set(cart.CustomerID, JSON.stringify(cart), 'EX', 86400);
  }
  async add(customerID: string, item: ProtoCartItem) {
    const cart = (await this.get(customerID)) ?? { CustomerID: customerID, Items: [] };
    const current = cart.Items.find((x) => x.ProductID === item.ProductID);
    if (current) current.Quantity += item.Quantity;
    else cart.Items.push(item);
    await this.save(cart);
    return cart;
  }
  async remove(customerID: string, productID: string) {
    const cart = await this.get(customerID);
    if (!cart) return null;
    cart.Items = cart.Items.filter((x) => x.ProductID !== productID);
    await this.save(cart);
    return cart;
  }
  async clear(customerID: string) {
    await this.client.del(customerID);
  }
  async close() {
    await this.client.quit();
  }
}
