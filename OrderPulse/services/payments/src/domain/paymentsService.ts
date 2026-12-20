import type { OrderEvent } from '@stratum/contracts-ts';
import type { PaymentProcessor } from './processor.js';

export interface OrdersGateway {
  updateOrderAfterPaymentLink(orderID: string, paymentLink: string): Promise<void>;
}

// Go: payments/service.go:11-37 | Inventory: F43
export class PaymentsDomainService {
  constructor(
    private readonly processor: PaymentProcessor,
    private readonly ordersGateway: OrdersGateway,
  ) {}

  async createPayment(order: OrderEvent): Promise<string> {
    const link = await this.processor.createPaymentLink(order);
    await this.ordersGateway.updateOrderAfterPaymentLink(order.ID, link);
    return link;
  }

  async refundPayment(order: OrderEvent): Promise<void> {
    await this.processor.refundPayment(order);
  }
}
