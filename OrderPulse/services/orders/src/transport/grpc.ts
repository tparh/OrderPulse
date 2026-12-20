import type { OmsApiPackage, ProtoItemsWithQuantity, ProtoOrder } from '@stratum/contracts-ts';
import { grpc } from '@stratum/grpc-kit';
import type { ProducerHandle } from '@stratum/messaging';
import { context, extractTraceContext, getTracer } from '@stratum/telemetry';
import { NoItemsError, NoStockError, type OrdersDomainService } from '../domain/ordersService.js';

type Callback<T> = (err: grpc.ServiceError | null, response?: T) => void;
function serviceError(code: grpc.status, err: unknown): grpc.ServiceError {
  const message = err instanceof Error ? err.message : String(err);
  const out = new Error(message) as grpc.ServiceError;
  out.code = code; out.details = message;
  return out;
}

function withTrace(spanName: string, metadata: grpc.Metadata, fn: () => Promise<void>): void {
  const carrier: Record<string, string | Buffer | undefined> = {};
  for (const [k, v] of Object.entries(metadata.getMap())) {
    if (typeof v === 'string' || Buffer.isBuffer(v)) carrier[k] = v;
  }
  const parentCtx = extractTraceContext(carrier, context.active());
  const tracer = getTracer('orders');
  context.with(parentCtx, () => {
    void tracer.startActiveSpan(spanName, async (span) => {
      try {
        await fn();
      } finally {
        span.end();
      }
    });
  });
}

// Go: orders/grpc_handler.go:20-66 | Inventory: F30-F33
export function registerOrdersGrpcHandlers(server: grpc.Server, api: OmsApiPackage, service: OrdersDomainService, producer: ProducerHandle): void {
  server.addService(api.OrderService.service, {
    UpdateOrder: (call: grpc.ServerUnaryCall<ProtoOrder, unknown>, cb: Callback<ProtoOrder>) => {
      withTrace('api.OrderService/UpdateOrder', call.metadata, async () => {
        await service.updateOrder(call.request).then((order) => cb(null, order)).catch((err: unknown) => cb(serviceError(grpc.status.INTERNAL, err)));
      });
    },
    GetOrder: (call: grpc.ServerUnaryCall<{ OrderID: string; CustomerID: string }, unknown>, cb: Callback<ProtoOrder>) => {
      withTrace('api.OrderService/GetOrder', call.metadata, async () => {
        await service.getOrder(call.request.OrderID, call.request.CustomerID).then((order) => cb(null, order)).catch((err: unknown) => cb(serviceError(grpc.status.INTERNAL, err)));
      });
    },
    GetCustomerOrders: (call: grpc.ServerUnaryCall<{ CustomerID: string }, unknown>, cb: Callback<{ Orders: ProtoOrder[] }>) => {
      withTrace('api.OrderService/GetCustomerOrders', call.metadata, async () => {
        await service.getCustomerOrders(call.request.CustomerID).then((Orders) => cb(null, { Orders })).catch((err: unknown) => cb(serviceError(grpc.status.INTERNAL, err)));
      });
    },
    CreateOrder: (call: grpc.ServerUnaryCall<{ customerID: string; Items?: ProtoItemsWithQuantity[] }, unknown>, cb: Callback<ProtoOrder>) => {
      withTrace('api.OrderService/CreateOrder', call.metadata, async () => {
        try {
          const items = await service.validateOrder(call.request.Items ?? []);
          const order = await service.createOrder(call.request.customerID, items);
          // Go deliberately ignores the publish error after its database commit.
          // proto-loader represents int64 as a string, but Go json.Marshal emits Item.Price
          // as a JSON number. Convert only at the Kafka JSON wire boundary.
          await producer.publish('order.created', order.ID, {
            ...order,
            Items: order.Items.map((item) => ({ ...item, Price: Number.parseInt(item.Price, 10) })),
          }).catch(() => undefined);
          cb(null, order);
        } catch (err: unknown) {
          cb(serviceError(err instanceof NoItemsError || err instanceof NoStockError ? grpc.status.FAILED_PRECONDITION : grpc.status.INTERNAL, err));
        }
      });
    },
  });
}
