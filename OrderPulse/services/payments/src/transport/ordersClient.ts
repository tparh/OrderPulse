import * as grpc from '@grpc/grpc-js';
import type { OmsApiPackage, ProtoOrder } from '@stratum/contracts-ts';
import { registerConsulGrpcResolver } from '@stratum/discovery';
import type { OrdersGateway } from '../domain/paymentsService.js';

export interface OrdersClientHandle extends OrdersGateway {
  close(): void;
}

type OrderServiceClient = grpc.Client & {
  UpdateOrder: (
    req: Partial<ProtoOrder>,
    options: grpc.CallOptions,
    cb: (err: grpc.ServiceError | null, res: ProtoOrder) => void,
  ) => void;
};

// Go: payments/gateway/grpc.go:10-33 | Inventory: F43
export function createOrdersGateway(
  api: OmsApiPackage,
  consulAddr: string,
  deadlineMs = 5000,
): OrdersClientHandle {
  registerConsulGrpcResolver(consulAddr);
  const client = new api.OrderService('consul:///orders', grpc.credentials.createInsecure(), {
    'grpc.service_config': JSON.stringify({
      loadBalancingConfig: [{ round_robin: {} }],
    }),
  }) as unknown as OrderServiceClient;

  return {
    updateOrderAfterPaymentLink: (orderID: string, paymentLink: string) =>
      new Promise<void>((resolve, reject) => {
        client.UpdateOrder(
          {
            ID: orderID,
            Status: 'waiting_payment',
            PaymentLink: paymentLink,
          },
          { deadline: new Date(Date.now() + deadlineMs) },
          (err) => {
            if (err) {
              reject(err);
              return;
            }
            resolve();
          },
        );
      }),
    close: () => client.close(),
  };
}
