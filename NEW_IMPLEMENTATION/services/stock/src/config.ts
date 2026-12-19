import { loadConfig, z } from '@stratum/config';

const StockEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  GRPC_ADDR: z.string().min(1).default('0.0.0.0:2002'),
  ADVERTISED_ADDR: z.string().min(1).default('localhost:2002'),
  CONSUL_ADDR: z.string().min(1).default('localhost:8500'),
  KAFKA_BROKERS: z.string().min(1).default('localhost:9092'),
  JAEGER_ADDR: z.string().min(1).default('localhost:4318'),
  DB_URI: z
    .string()
    .min(1)
    .default('postgres://postgres:password@localhost:5436/stock?sslmode=disable'),
});

export type StockConfig = z.infer<typeof StockEnvSchema>;

/**
 * Loads and validates stock service configuration.
 * // Go: stock/main.go:22-30 | Inventory: F34-F37, F44
 */
export function loadStockConfig(
  env: Record<string, string | undefined> = process.env,
): StockConfig {
  return loadConfig(StockEnvSchema, env);
}

export function parseHostPort(addr: string, fallbackPort = 2002): { host: string; port: number } {
  const idx = addr.lastIndexOf(':');
  if (idx === -1) return { host: addr || 'localhost', port: fallbackPort };
  const host = addr.slice(0, idx) || 'localhost';
  const port = Number.parseInt(addr.slice(idx + 1), 10);
  return { host, port: Number.isFinite(port) ? port : fallbackPort };
}
