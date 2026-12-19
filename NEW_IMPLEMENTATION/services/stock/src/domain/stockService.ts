import type { ProtoItem, ProtoItemsWithQuantity } from '@stratum/contracts-ts';
import type { StockStore } from '../infra/db.js';

export interface CheckStockResult {
  InStock: boolean;
  Items: ProtoItem[];
}

/**
 * Domain service for stock operations.
 * // Go: stock/service.go:9-72 | Inventory: F34-F37, F44
 */
export class StockDomainService {
  constructor(private readonly store: StockStore) {}

  async checkIfItemsAreInStock(requested: ProtoItemsWithQuantity[]): Promise<CheckStockResult> {
    // Go: stock/service.go:17-52 | Inventory: F34
    const ids = requested.map((r) => r.ID);
    const itemsInStock = await this.store.getItems(ids);

    for (const stockItem of itemsInStock) {
      for (const reqItem of requested) {
        if (stockItem.ID === reqItem.ID && stockItem.Quantity < reqItem.Quantity) {
          return { InStock: false, Items: itemsInStock };
        }
      }
    }

    const items: ProtoItem[] = [];
    for (const stockItem of itemsInStock) {
      for (const reqItem of requested) {
        if (stockItem.ID === reqItem.ID) {
          items.push({
            ID: stockItem.ID,
            Name: stockItem.Name,
            PriceID: stockItem.PriceID,
            Quantity: reqItem.Quantity,
            Price: stockItem.Price,
          });
        }
      }
    }

    return { InStock: true, Items: items };
  }

  async getItems(ids: string[]): Promise<ProtoItem[]> {
    // Go: stock/service.go:54-56 | Inventory: F35
    return this.store.getItems(ids);
  }

  async createItem(item: ProtoItem): Promise<ProtoItem> {
    // Go: stock/service.go:66-68 | Inventory: F36
    return this.store.createItem(item);
  }

  async updateItem(item: ProtoItem): Promise<ProtoItem> {
    // Go: stock/service.go:70-72 | Inventory: F37
    return this.store.updateItem(item);
  }

  async decrementItems(items: Array<{ ID: string; Quantity: number }>): Promise<void> {
    // Go: stock/service.go:58-60 | Inventory: F44
    return this.store.decrementItems(items);
  }

  async incrementItems(items: Array<{ ID: string; Quantity: number }>): Promise<void> {
    // Go: stock/service.go:62-64 | Inventory: F44
    return this.store.incrementItems(items);
  }
}
