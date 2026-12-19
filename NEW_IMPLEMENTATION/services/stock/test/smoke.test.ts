import { describe, expect, it } from 'vitest';
import type { ProtoItem } from '@stratum/contracts-ts';
import { StockDomainService } from '../src/domain/stockService.js';
import type { StockStore } from '../src/infra/db.js';
import { SERVICE_NAME } from '../src/index.js';

function createFakeStore(initial: ProtoItem[]): StockStore {
  const map = new Map(initial.map((i) => [i.ID, { ...i }]));
  return {
    getItems: async (ids) => {
      const all = [...map.values()].sort((a, b) => a.ID.localeCompare(b.ID));
      return ids.length === 0 ? all : all.filter((i) => ids.includes(i.ID));
    },
    createItem: async (item) => {
      map.set(item.ID, { ...item });
      return item;
    },
    updateItem: async (item) => {
      if (!map.has(item.ID)) throw new Error(`item with id ${item.ID} not found`);
      map.set(item.ID, { ...item });
      return item;
    },
    decrementItems: async (items) => {
      for (const req of items) {
        const cur = map.get(req.ID);
        if (!cur || cur.Quantity < req.Quantity) throw new Error('insufficient stock');
        cur.Quantity -= req.Quantity;
      }
    },
    incrementItems: async (items) => {
      for (const req of items) {
        const cur = map.get(req.ID);
        if (cur) cur.Quantity += req.Quantity;
      }
    },
    close: async () => {},
  };
}

describe('stock domain service', () => {
  it('exports SERVICE_NAME', () => {
    expect(SERVICE_NAME).toBe('stock');
  });

  it('checks stock availability and returns requested quantities when in stock', async () => {
    const store = createFakeStore([
      { ID: '1', Name: 'Cheese Burger', Quantity: 20, PriceID: 'p1', Price: '19900' },
      { ID: '2', Name: 'Potato Chips', Quantity: 2, PriceID: 'p2', Price: '9900' },
    ]);
    const svc = new StockDomainService(store);

    const ok = await svc.checkIfItemsAreInStock([{ ID: '1', Quantity: 3 }]);
    expect(ok.InStock).toBe(true);
    expect(ok.Items[0]?.Quantity).toBe(3);

    const insufficient = await svc.checkIfItemsAreInStock([{ ID: '2', Quantity: 5 }]);
    expect(insufficient.InStock).toBe(false);
  });
});
