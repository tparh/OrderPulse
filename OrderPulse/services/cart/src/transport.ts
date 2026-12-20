import type { OmsApiPackage, ProtoCart, ProtoCartItem } from '@stratum/contracts-ts';
import { grpc } from '@stratum/grpc-kit';
import { context, extractTraceContext, getTracer } from '@stratum/telemetry';
import { RedisCartStore } from './store.js';

const err = (message: string) =>
  Object.assign(new Error(message), {
    code: grpc.status.INTERNAL,
    details: message,
  }) as grpc.ServiceError;

function runWithTrace<T>(
  spanName: string,
  metadata: grpc.Metadata,
  cb: (e: grpc.ServiceError | null, r?: T) => void,
  fn: () => Promise<T>,
): void {
  const carrier: Record<string, string | Buffer | undefined> = {};
  for (const [k, v] of Object.entries(metadata.getMap())) {
    if (typeof v === 'string' || Buffer.isBuffer(v)) carrier[k] = v;
  }
  const parentCtx = extractTraceContext(carrier, context.active());
  const tracer = getTracer('cart');
  context.with(parentCtx, () => {
    void tracer.startActiveSpan(spanName, async (span) => {
      try {
        const res = await fn();
        cb(null, res);
      } catch (e) {
        cb(err(`${spanName} failed: ${String(e)}`));
      } finally {
        span.end();
      }
    });
  });
}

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
      runWithTrace('api.CartService/AddItem', call.metadata, cb, () =>
        store.add(call.request.CustomerID, call.request.Item ?? { ProductID: '', Quantity: 0 }),
      ),
    RemoveItem: (
      call: grpc.ServerUnaryCall<{ CustomerID: string; ProductID: string }, unknown>,
      cb: (e: grpc.ServiceError | null, r?: ProtoCart) => void,
    ) =>
      runWithTrace('api.CartService/RemoveItem', call.metadata, cb, async () => {
        return (await store.remove(call.request.CustomerID, call.request.ProductID)) ?? empty(call.request.CustomerID);
      }),
    GetCart: (
      call: grpc.ServerUnaryCall<{ CustomerID: string }, unknown>,
      cb: (e: grpc.ServiceError | null, r?: ProtoCart) => void,
    ) =>
      runWithTrace('api.CartService/GetCart', call.metadata, cb, async () => {
        return (await store.get(call.request.CustomerID)) ?? empty(call.request.CustomerID);
      }),
    ClearCart: (
      call: grpc.ServerUnaryCall<{ CustomerID: string }, unknown>,
      cb: (e: grpc.ServiceError | null, r?: ProtoCart) => void,
    ) =>
      runWithTrace('api.CartService/ClearCart', call.metadata, cb, async () => {
        await store.clear(call.request.CustomerID);
        return empty(call.request.CustomerID);
      }),
  });
}
