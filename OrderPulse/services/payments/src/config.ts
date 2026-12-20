import { loadConfig, z } from '@stratum/config';

const BooleanFlagSchema = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => {
    if (typeof value === 'boolean') return value;
    if (value === undefined) return false;
    return value.toLowerCase() === 'true' || value === '1';
  });

const PaymentsEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  GRPC_ADDRESS: z.string().min(1).default('0.0.0.0:2001'),
  HTTP_ADDR: z.string().min(1).default('0.0.0.0:8081'),
  ADVERTISED_ADDR: z.string().min(1).default('localhost:2001'),
  CONSUL_ADDR: z.string().min(1).default('localhost:8500'),
  KAFKA_BROKERS: z.string().min(1).default('localhost:9092'),
  JAEGER_ADDR: z.string().min(1).default('localhost:4318'),
  DB_URI: z
    .string()
    .min(1)
    .default('postgres://postgres:password@localhost:5434/payments?sslmode=disable'),
  GATEWAY_HTTP_ADDRESS: z.string().min(1).default('http://localhost:8080'),
  RAZORPAY_KEY_ID: z.string().default(''),
  RAZORPAY_KEY_SECRET: z.string().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().default(''),
  RAZORPAY_ITEM_PRICES: z.string().default(''),
  ENABLE_PAYMENT_MOCK: BooleanFlagSchema,
});

export type PaymentsConfig = z.infer<typeof PaymentsEnvSchema>;

// Go: payments/main.go:29-41, 81-91 | Decision: D1 | Inventory: F28, F29, F43
export function loadPaymentsConfig(
  env: Record<string, string | undefined> = process.env,
): PaymentsConfig {
  const cfg = loadConfig(PaymentsEnvSchema, env);

  if (cfg.ENABLE_PAYMENT_MOCK && cfg.NODE_ENV === 'production') {
    throw new Error(
      'ENABLE_PAYMENT_MOCK=true is forbidden when NODE_ENV=production (Decision D1).',
    );
  }

  return cfg;
}

export function parseHostPort(addr: string, fallbackPort = 2001): { host: string; port: number } {
  const idx = addr.lastIndexOf(':');
  if (idx === -1) return { host: addr || 'localhost', port: fallbackPort };
  const port = Number.parseInt(addr.slice(idx + 1), 10);
  return {
    host: addr.slice(0, idx) || '0.0.0.0',
    port: Number.isFinite(port) ? port : fallbackPort,
  };
}
