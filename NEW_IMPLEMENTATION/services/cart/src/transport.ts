import type { OmsApiPackage, ProtoCart, ProtoCartItem } from '@stratum/contracts-ts';
import { grpc } from '@stratum/grpc-kit';
import { RedisCartStore } from './store.js';
const err = (message: string) =>
  Object.assign(new Error(message), {
    code: grpc.status.INTERNAL,
    details: message,
  }) as grpc.ServiceError;
export function registerCartGrpcHandlers(
  server: grpc.Server,
  api: OmsApiPackage,
  store: RedisCartStore,
) {
  const empty = (CustomerID: string): ProtoCart => ({ CustomerID, Items: [] });
  server.addService(api.CartService.service, {
    AddItem: (
      call: grpc.ServerUnaryCall<{ CustomerID: string; Item?: ProtoCartItem }, unknown>,
      cb: (e: grpc.ServiceError | null, r?: ProtoCart) => void,
    ) =>
      void store
        .add(call.request.CustomerID, call.request.Item ?? { ProductID: '', Quantity: 0 })
        .then((x) => cb(null, x))
        .catch((e) => cb(err(`failed to add item: ${String(e)}`))),
    RemoveItem: (
      call: grpc.ServerUnaryCall<{ CustomerID: string; ProductID: string }, unknown>,
      cb: (e: grpc.ServiceError | null, r?: ProtoCart) => void,
    ) =>
      void store
        .remove(call.request.CustomerID, call.request.ProductID)
        .then((x) => cb(null, x ?? empty(call.request.CustomerID)))
        .catch((e) => cb(err(`failed to remove item: ${String(e)}`))),
    GetCart: (
      call: grpc.ServerUnaryCall<{ CustomerID: string }, unknown>,
      cb: (e: grpc.ServiceError | null, r?: ProtoCart) => void,
    ) =>
      void store
        .get(call.request.CustomerID)
        .then((x) => cb(null, x ?? empty(call.request.CustomerID)))
        .catch((e) => cb(err(`failed to get cart: ${String(e)}`))),
    ClearCart: (
      call: grpc.ServerUnaryCall<{ CustomerID: string }, unknown>,
      cb: (e: grpc.ServiceError | null, r?: ProtoCart) => void,
    ) =>
      void store
        .clear(call.request.CustomerID)
        .then(() => cb(null, empty(call.request.CustomerID)))
        .catch((e) => cb(err(`failed to clear cart: ${String(e)}`))),
  });
}
