import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolves the frozen verbatim oms.proto path in NEW_IMPLEMENTATION/contracts/proto/oms.proto.
 */
export function getOmsProtoPath(): string {
  return path.resolve(__dirname, '../../../contracts/proto/oms.proto');
}

export interface ProtoItem {
  ID: string;
  Name: string;
  Quantity: number;
  PriceID: string;
  Price: string; // int64 serialized as string by proto-loader (longs: String)
}

export interface ProtoItemsWithQuantity {
  ID: string;
  Quantity: number;
}

export interface ProtoOrder {
  ID: string;
  customerID: string;
  Status: string;
  Items: ProtoItem[];
  PaymentLink: string;
}

export interface ProtoCartItem {
  ProductID: string;
  Quantity: number;
}

export interface ProtoCart {
  CustomerID: string;
  Items: ProtoCartItem[];
}

export interface OmsApiPackage {
  OrderService: grpc.ServiceClientConstructor & { service: grpc.ServiceDefinition };
  StockService: grpc.ServiceClientConstructor & { service: grpc.ServiceDefinition };
  UserService: grpc.ServiceClientConstructor & { service: grpc.ServiceDefinition };
  CartService: grpc.ServiceClientConstructor & { service: grpc.ServiceDefinition };
}

export function loadOmsApiPackage(protoPath: string = getOmsProtoPath()): OmsApiPackage {
  const packageDef = protoLoader.loadSync(protoPath, {
    keepCase: false,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
  });
  const loaded = grpc.loadPackageDefinition(packageDef) as unknown as { api: OmsApiPackage };
  return loaded.api;
}

export const KAFKA_TOPICS = [
  'user.otp_requested',
  'user.registered',
  'order.created',
  'order.paid',
  'order.failed',
  'order.cancelled',
  'order.refunded',
  'order.stock_failed',
  'dlq.main',
] as const;

export type KafkaTopic = (typeof KAFKA_TOPICS)[number];

export const OrderItemEventSchema = z.object({
  ID: z.string(),
  Name: z.string().optional(),
  Quantity: z.number().int(),
  PriceID: z.string().optional(),
  Price: z.union([z.number(), z.string()]).optional(),
});

export const OrderEventSchema = z.object({
  ID: z.string(),
  customerID: z.string(),
  Status: z.string(),
  Items: z.array(OrderItemEventSchema).optional(),
  PaymentLink: z.string().optional(),
});

export type OrderEvent = z.infer<typeof OrderEventSchema>;

export const UserOTPRequestedEventSchema = z.object({
  email: z.string().email(),
  name: z.string(),
  otp: z.string(),
  expiresInSeconds: z.number().int(),
  requestedAt: z.string(),
});

export type UserOTPRequestedEvent = z.infer<typeof UserOTPRequestedEventSchema>;

export const UserRegisteredEventSchema = z.union([
  z.object({
    AccessToken: z.string(),
    RefreshToken: z.string(),
    CustomerID: z.string(),
  }),
  z.object({
    email: z.string().email(),
    name: z.string(),
    customerID: z.string(),
    role: z.string(),
    provider: z.string().optional(),
    registeredAt: z.string(),
  }),
]);

export type UserRegisteredEvent = z.infer<typeof UserRegisteredEventSchema>;
