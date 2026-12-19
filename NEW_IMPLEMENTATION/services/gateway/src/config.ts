import { loadConfig, z } from '@stratum/config';

const BooleanFlagSchema = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => {
    if (typeof value === 'boolean') return value;
    if (value === undefined) return false;
    return value.toLowerCase() === 'true' || value === '1';
  });

const GatewayEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  HTTP_ADDR: z.string().min(1).default(':8080'),
  GATEWAY_HTTP_ADDRESS: z.string().min(1).default('http://localhost:8080'),
  ADVERTISED_ADDR: z.string().min(1).default('localhost:8080'),
  CONSUL_ADDR: z.string().min(1).default('localhost:8500'),
  JAEGER_ADDR: z.string().min(1).default('localhost:4318'),
  KAFKA_BROKERS: z.string().min(1).default('localhost:9092'),
  REDIS_ADDR: z.string().min(1).default('localhost:6379'),
  DB_URI: z
    .string()
    .min(1)
    .default('postgres://postgres:password@localhost:5435/gateway?sslmode=disable'),
  PAYMENTS_HTTP_ADDR: z.string().min(1).default('http://localhost:8081'),
  JWT_SECRET_KEY: z.string().min(1),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_REDIRECT_URL: z
    .string()
    .min(1)
    .default('http://localhost:8080/api/auth/google/callback'),
  FRONTEND_URL: z.string().min(1).default('http://localhost:5173'),
  ADMIN_EMAIL: z.string().min(1).default('admin@stratum.com'),
  ENABLE_DEV_SANDBOX: BooleanFlagSchema,
});

export type GatewayConfig = z.infer<typeof GatewayEnvSchema>;

// Go: gateway/main.go:24-39 | Decision: D1 | Inventory: F01-F27
export function loadGatewayConfig(
  env: Record<string, string | undefined> = process.env,
): GatewayConfig {
  const cfg = loadConfig(GatewayEnvSchema, env);

  if (cfg.ENABLE_DEV_SANDBOX && cfg.NODE_ENV === 'production') {
    throw new Error(
      'ENABLE_DEV_SANDBOX=true is forbidden when NODE_ENV=production (Decision D1).',
    );
  }

  return cfg;
}

export function parseHostPort(addr: string, fallbackPort = 8080): { host: string; port: number } {
  const idx = addr.lastIndexOf(':');
  if (idx === -1) return { host: addr || '0.0.0.0', port: fallbackPort };
  const port = Number.parseInt(addr.slice(idx + 1), 10);
  return {
    host: addr.slice(0, idx) || '0.0.0.0',
    port: Number.isFinite(port) ? port : fallbackPort,
  };
}
