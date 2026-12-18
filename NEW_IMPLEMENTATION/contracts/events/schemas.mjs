import { z } from 'zod';

export const OrderItemSchema = z.object({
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
  Items: z.array(OrderItemSchema).optional(),
  PaymentLink: z.string().optional(),
});

export const UserOTPRequestedSchema = z.object({
  email: z.string().email(),
  name: z.string(),
  otp: z.string(),
  expiresInSeconds: z.number().int(),
  requestedAt: z.string(),
});

export const UserRegisteredSchema = z.union([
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

export const TOPIC_SCHEMAS = {
  'user.otp_requested': UserOTPRequestedSchema,
  'user.registered': UserRegisteredSchema,
  'order.created': OrderEventSchema,
  'order.paid': OrderEventSchema,
  'order.cancelled': OrderEventSchema,
  'order.failed': OrderEventSchema,
  'order.stock_failed': OrderEventSchema,
  'order.refunded': OrderEventSchema,
};
