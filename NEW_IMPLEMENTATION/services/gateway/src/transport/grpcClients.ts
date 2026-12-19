import * as grpc from '@grpc/grpc-js';
import type {
  OmsApiPackage,
  ProtoCart,
  ProtoCartItem,
  ProtoItem,
  ProtoItemsWithQuantity,
  ProtoOrder,
} from '@stratum/contracts-ts';
import { registerConsulGrpcResolver } from '@stratum/discovery';
import { injectTraceHeaders } from '@stratum/telemetry';

export interface OrdersGateway {
  createOrder(req: { customerID: string; Items: ProtoItemsWithQuantity[] }): Promise<ProtoOrder>;
  getOrder(orderID: string, customerID: string): Promise<ProtoOrder>;
  getCustomerOrders(customerID: string): Promise<ProtoOrder[]>;
}

export interface StockGateway {
  getItems(): Promise<ProtoItem[]>;
  createItem(item: ProtoItem): Promise<ProtoItem>;
  updateItem(item: ProtoItem): Promise<ProtoItem>;
}

export interface CartGateway {
  getCart(customerID: string): Promise<ProtoCart>;
  addItem(customerID: string, item: ProtoCartItem): Promise<ProtoCart>;
  removeItem(customerID: string, productID: string): Promise<ProtoCart>;
  clearCart(customerID: string): Promise<ProtoCart>;
}

export interface GatewayGrpcClients {
  orders: OrdersGateway;
  stock: StockGateway;
  cart: CartGateway;
  close(): void;
}

type UnaryFn<Req, Res> = (
  req: Req,
  metadata: grpc.Metadata,
  options: grpc.CallOptions,
  cb: (err: grpc.ServiceError | null, res: Res) => void,
) => void;

function buildTraceMetadata(): grpc.Metadata {
  const metadata = new grpc.Metadata();
  const headers = injectTraceHeaders();
  for (const [k, v] of Object.entries(headers)) {
    metadata.set(k, v);
  }
  return metadata;
}

function callUnary<Req, Res>(
  client: grpc.Client,
  method: string,
  req: Req,
  deadlineMs: number,
): Promise<Res> {
  return new Promise<Res>((resolve, reject) => {
    const fn = (client as unknown as Record<string, UnaryFn<Req, Res>>)[method]!;
    fn.call(
      client,
      req,
      buildTraceMetadata(),
      { deadline: new Date(Date.now() + deadlineMs) },
      (err, res) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(res);
      },
    );
  });
}

// Go: gateway/gateway/grpc.go:11-149 | Inventory: F12-F27
export function createGatewayGrpcClients(
  api: OmsApiPackage,
  consulAddr: string,
  deadlineMs = 5000,
): GatewayGrpcClients {
  registerConsulGrpcResolver(consulAddr);
  const channelOptions: grpc.ChannelOptions = {
    'grpc.service_config': JSON.stringify({
      loadBalancingConfig: [{ round_robin: {} }],
    }),
  };

  const ordersClient = new api.OrderService(
    'consul:///orders',
    grpc.credentials.createInsecure(),
    channelOptions,
  );
  const stockClient = new api.StockService(
    'consul:///stock',
    grpc.credentials.createInsecure(),
    channelOptions,
  );
  const cartClient = new api.CartService(
    'consul:///cart',
    grpc.credentials.createInsecure(),
    channelOptions,
  );

  return {
    orders: {
      createOrder: (req) =>
        callUnary<{ customerID: string; Items: ProtoItemsWithQuantity[] }, ProtoOrder>(
          ordersClient,
          'CreateOrder',
          req,
          deadlineMs,
        ),
      getOrder: (orderID, customerID) =>
        callUnary<{ OrderID: string; CustomerID: string }, ProtoOrder>(
          ordersClient,
          'GetOrder',
          { OrderID: orderID, CustomerID: customerID },
          deadlineMs,
        ),
      getCustomerOrders: async (customerID) => {
        const res = await callUnary<{ CustomerID: string }, { Orders?: ProtoOrder[] }>(
          ordersClient,
          'GetCustomerOrders',
          { CustomerID: customerID },
          deadlineMs,
        );
        return res.Orders ?? [];
      },
    },
    stock: {
      getItems: async () => {
        const res = await callUnary<Record<string, never>, { Items?: ProtoItem[] }>(
          stockClient,
          'GetItems',
          {},
          deadlineMs,
        );
        return res.Items ?? [];
      },
      createItem: (item) =>
        callUnary<{ Item: ProtoItem }, ProtoItem>(stockClient, 'CreateItem', { Item: item }, deadlineMs),
      updateItem: (item) =>
        callUnary<{ Item: ProtoItem }, ProtoItem>(stockClient, 'UpdateItem', { Item: item }, deadlineMs),
    },
    cart: {
      getCart: (customerID) =>
        callUnary<{ CustomerID: string }, ProtoCart>(cartClient, 'GetCart', { CustomerID: customerID }, deadlineMs),
      addItem: (customerID, item) =>
        callUnary<{ CustomerID: string; Item: ProtoCartItem }, ProtoCart>(
          cartClient,
          'AddItem',
          { CustomerID: customerID, Item: item },
          deadlineMs,
        ),
      removeItem: (customerID, productID) =>
        callUnary<{ CustomerID: string; ProductID: string }, ProtoCart>(
          cartClient,
          'RemoveItem',
          { CustomerID: customerID, ProductID: productID },
          deadlineMs,
        ),
      clearCart: (customerID) =>
        callUnary<{ CustomerID: string }, ProtoCart>(cartClient, 'ClearCart', { CustomerID: customerID }, deadlineMs),
    },
    close: () => {
      ordersClient.close();
      stockClient.close();
      cartClient.close();
    },
  };
}
