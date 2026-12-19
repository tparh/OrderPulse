import * as grpc from '@grpc/grpc-js';
import type { OmsApiPackage, ProtoOrder } from '@stratum/contracts-ts';
import { registerConsulGrpcResolver } from '@stratum/discovery';
import type { KitchenOrdersGateway } from '../domain/kitchenService.js';

export interface OrdersClientHandle extends KitchenOrdersGateway {
  close(): void;
}

type OrderServiceClient = grpc.Client & {
  UpdateOrder: (
    req: Partial<ProtoOrder>,
    options: grpc.CallOptions,
    cb: (err: grpc.ServiceError | null, res: ProtoOrder) => void,
  ) => void;
};

// Go: kitchen/gateway/grpc.go:11-30 | Inventory: F45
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
    updateOrder: (order) =>
      new Promise<void>((resolve, reject) => {
        client.UpdateOrder(
          {
            ID: order.ID,
            customerID: order.customerID,
            Status: order.Status,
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
