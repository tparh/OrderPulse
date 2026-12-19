import type { OmsApiPackage, ProtoItem, ProtoItemsWithQuantity } from '@stratum/contracts-ts';
import { createConsulGrpcClient, withDeadline } from '@stratum/grpc-kit';
import type { StockGateway } from '../domain/ordersService.js';

// Go: orders/gateway/grpc.go:13-28 | Inventory: F30
export function createStockGateway(api: OmsApiPackage, consulAddr: string): StockGateway {
  const client = createConsulGrpcClient(api.StockService, 'stock', consulAddr) as unknown as {
    CheckIfItemIsInStock: (request: { Items: ProtoItemsWithQuantity[] }, options: ReturnType<typeof withDeadline>, cb: (err: Error | null, result: { InStock: boolean; Items: ProtoItem[] }) => void) => void;
    close: () => void;
  };
  return {
    checkIfItemIsInStock: (Items) => new Promise((resolve, reject) => client.CheckIfItemIsInStock({ Items }, withDeadline(5000), (err, result) => err ? reject(err) : resolve(result))),
    close: () => client.close(),
  };
}
