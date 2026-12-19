import { loadConfig, z } from '@stratum/config';
const Schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  GRPC_ADDR: z.string().default('0.0.0.0:2005'),
  ADVERTISED_ADDR: z.string().default('localhost:2005'),
  CONSUL_ADDR: z.string().default('localhost:8500'),
  JAEGER_ADDR: z.string().default('localhost:4318'),
  REDIS_ADDR: z.string().default('localhost:6379'),
});
export type CartConfig = z.infer<typeof Schema>;
export const loadCartConfig = (env: Record<string, string | undefined> = process.env): CartConfig =>
  loadConfig(Schema, env);
export function parseHostPort(addr: string, fallback: number) {
  const i = addr.lastIndexOf(':');
  const port = Number.parseInt(addr.slice(i + 1), 10);
  return { host: i < 0 ? addr : addr.slice(0, i), port: Number.isFinite(port) ? port : fallback };
}
