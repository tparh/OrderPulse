import type { OrderEvent } from '@stratum/contracts-ts';
import type { Logger } from '@stratum/logger';

export interface KitchenOrdersGateway {
  updateOrder(order: { ID: string; customerID: string; Status: string }): Promise<void>;
}

// Go: kitchen/kafka_consumer.go:58-95 | Inventory: F45
export class KitchenDomainService {
  constructor(
    private readonly ordersGateway: KitchenOrdersGateway,
    private readonly logger: Logger,
    private readonly cookDelayMs = 5000,
  ) {}

  async cookOrder(): Promise<void> {
    this.logger.info({ cookDelayMs: this.cookDelayMs }, 'Cooking order...');
    if (this.cookDelayMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, this.cookDelayMs));
    }
    this.logger.info('Order cooked!');
  }

  async handlePaidOrder(order: OrderEvent): Promise<boolean> {
    if (order.Status !== 'paid') {
      return false;
    }

    await this.cookOrder();
    await this.ordersGateway.updateOrder({
      ID: order.ID,
      customerID: order.customerID,
      Status: 'ready',
    });
    return true;
  }
}
