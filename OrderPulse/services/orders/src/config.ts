import { loadConfig, z } from '@stratum/config';

const OrdersEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  GRPC_ADDR: z.string().min(1).default('0.0.0.0:2000'),
  ADVERTISED_ADDR: z.string().min(1).default('localhost:2000'),
  CONSUL_ADDR: z.string().min(1).default('localhost:8500'),
  KAFKA_BROKERS: z.string().min(1).default('localhost:9092'),
  JAEGER_ADDR: z.string().min(1).default('localhost:4318'),
  DB_URI: z.string().min(1).default('postgres://postgres:password@localhost:5433/orders?sslmode=disable'),
});

export type OrdersConfig = z.infer<typeof OrdersEnvSchema>;

// Go: orders/main.go:22-30 | Inventory: F30-F33, F42
export function loadOrdersConfig(env: Record<string, string | undefined> = process.env): OrdersConfig {
  return loadConfig(OrdersEnvSchema, env);
}

export function parseHostPort(addr: string, fallbackPort = 2000): { host: string; port: number } {
  const idx = addr.lastIndexOf(':');
  if (idx === -1) return { host: addr || 'localhost', port: fallbackPort };
  const port = Number.parseInt(addr.slice(idx + 1), 10);
  return { host: addr.slice(0, idx) || 'localhost', port: Number.isFinite(port) ? port : fallbackPort };
}
