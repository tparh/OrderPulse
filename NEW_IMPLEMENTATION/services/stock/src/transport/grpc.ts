import type { OmsApiPackage, ProtoItem, ProtoItemsWithQuantity } from '@stratum/contracts-ts';
import { grpc } from '@stratum/grpc-kit';
import type { StockDomainService } from '../domain/stockService.js';

type UnaryCallback<TRes> = (err: grpc.ServiceError | null, res?: TRes) => void;

function toServiceError(code: grpc.status, err: unknown): grpc.ServiceError {
  const message = err instanceof Error ? err.message : String(err);
  const error = new Error(message) as grpc.ServiceError;
  error.code = code;
  error.details = message;
  return error;
}

/**
 * Registers gRPC StockService handlers on `server`.
 * // Go: stock/grpc_handler.go:18-64 | Inventory: F34-F37
 */
export function registerStockGrpcHandlers(
  server: grpc.Server,
  api: OmsApiPackage,
  service: StockDomainService,
): void {
  server.addService(api.StockService.service, {
    CheckIfItemIsInStock: (
      call: grpc.ServerUnaryCall<{ Items?: ProtoItemsWithQuantity[] }, unknown>,
      cb: UnaryCallback<{ InStock: boolean; Items: ProtoItem[] }>,
    ) => {
      // Go: stock/grpc_handler.go:29-39 | Inventory: F34
      void service
        .checkIfItemsAreInStock(call.request.Items ?? [])
        .then((res) => cb(null, res))
        .catch((err: unknown) => cb(toServiceError(grpc.status.INTERNAL, err)));
    },

    GetItems: (
      call: grpc.ServerUnaryCall<{ ItemIDs?: string[] }, unknown>,
      cb: UnaryCallback<{ Items: ProtoItem[] }>,
    ) => {
      // Go: stock/grpc_handler.go:41-50 | Inventory: F35
      void service
        .getItems(call.request.ItemIDs ?? [])
        .then((items) => cb(null, { Items: items }))
        .catch((err: unknown) => cb(toServiceError(grpc.status.INTERNAL, err)));
    },

    CreateItem: (
      call: grpc.ServerUnaryCall<{ Item?: ProtoItem | null }, unknown>,
      cb: UnaryCallback<ProtoItem>,
    ) => {
      // Go: stock/grpc_handler.go:52-57 | Inventory: F36
      if (!call.request?.Item) {
        cb(toServiceError(grpc.status.INVALID_ARGUMENT, 'item is required'));
        return;
      }
      void service
        .createItem(call.request.Item)
        .then((item) => cb(null, item))
        .catch((err: unknown) => cb(toServiceError(grpc.status.INTERNAL, err)));
    },

    UpdateItem: (
      call: grpc.ServerUnaryCall<{ Item?: ProtoItem | null }, unknown>,
      cb: UnaryCallback<ProtoItem>,
    ) => {
      // Go: stock/grpc_handler.go:59-64 | Inventory: F37
      if (!call.request?.Item) {
        cb(toServiceError(grpc.status.INVALID_ARGUMENT, 'item is required'));
        return;
      }
      void service
        .updateItem(call.request.Item)
        .then((item) => cb(null, item))
        .catch((err: unknown) => cb(toServiceError(grpc.status.INTERNAL, err)));
    },
  });
}
