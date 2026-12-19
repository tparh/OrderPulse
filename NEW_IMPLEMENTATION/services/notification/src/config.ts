import { loadConfig, z } from '@stratum/config';

const NotificationEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  ADVERTISED_ADDR: z.string().min(1).default('localhost:2006'),
  CONSUL_ADDR: z.string().min(1).default('localhost:8500'),
  KAFKA_BROKERS: z.string().min(1).default('localhost:9092'),
  JAEGER_ADDR: z.string().min(1).default('localhost:4318'),
  SMTP_HOST: z.string().min(1).default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_EMAIL: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_SENDER_NAME: z.string().min(1).default('OrderPulse'),
  FRONTEND_URL: z.string().min(1).default('http://localhost:5173'),
});

export type NotificationConfig = z.infer<typeof NotificationEnvSchema>;

// Go: notification/main.go:14-27 | Inventory: F46
export function loadNotificationConfig(
  env: Record<string, string | undefined> = process.env,
): NotificationConfig {
  return loadConfig(NotificationEnvSchema, env);
}

export function parseHostPort(addr: string, fallbackPort = 2006): { host: string; port: number } {
  const idx = addr.lastIndexOf(':');
  if (idx === -1) return { host: addr || 'localhost', port: fallbackPort };
  const port = Number.parseInt(addr.slice(idx + 1), 10);
  return {
    host: addr.slice(0, idx) || 'localhost',
    port: Number.isFinite(port) ? port : fallbackPort,
  };
}
