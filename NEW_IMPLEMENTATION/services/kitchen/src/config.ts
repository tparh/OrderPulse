import { loadConfig, z } from '@stratum/config';

const KitchenEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  GRPC_ADDR: z.string().min(1).default('0.0.0.0:2003'),
  ADVERTISED_ADDR: z.string().min(1).default('localhost:2003'),
  CONSUL_ADDR: z.string().min(1).default('localhost:8500'),
  KAFKA_BROKERS: z.string().min(1).default('localhost:9092'),
  JAEGER_ADDR: z.string().min(1).default('localhost:4318'),
  COOK_DELAY_MS: z.coerce.number().int().min(0).default(5000),
});

export type KitchenConfig = z.infer<typeof KitchenEnvSchema>;

// Go: kitchen/main.go:22-29 | Inventory: F45
export function loadKitchenConfig(
  env: Record<string, string | undefined> = process.env,
): KitchenConfig {
  return loadConfig(KitchenEnvSchema, env);
}

export function parseHostPort(addr: string, fallbackPort = 2003): { host: string; port: number } {
  const idx = addr.lastIndexOf(':');
  if (idx === -1) return { host: addr || 'localhost', port: fallbackPort };
  const port = Number.parseInt(addr.slice(idx + 1), 10);
  return {
    host: addr.slice(0, idx) || '0.0.0.0',
    port: Number.isFinite(port) ? port : fallbackPort,
  };
}
