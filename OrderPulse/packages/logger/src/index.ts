import pino, { type DestinationStream, type Logger as PinoLogger } from 'pino';
import { trace } from '@opentelemetry/api';

export type Logger = PinoLogger;

export const DEFAULT_REDACT_PATHS: string[] = [
  'password',
  '*.password',
  'token',
  '*.token',
  'accessToken',
  '*.accessToken',
  'refreshToken',
  '*.refreshToken',
  'otp',
  '*.otp',
  'secret',
  '*.secret',
  'authorization',
  '*.authorization',
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'headers.cookie',
  'JWT_SECRET_KEY',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'SMTP_PASSWORD',
];

export interface CreateLoggerOptions {
  service: string;
  level?: string;
  destination?: DestinationStream;
}

/**
 * Creates a structured JSON logger with automatic secret redaction and active OTel trace correlation.
 */
export function createLogger(options: CreateLoggerOptions): Logger {
  const pinoOptions: pino.LoggerOptions = {
    level: options.level ?? process.env['LOG_LEVEL'] ?? 'info',
    base: { service: options.service },
    redact: {
      paths: DEFAULT_REDACT_PATHS,
      censor: '[REDACTED]',
    },
    mixin() {
      const span = trace.getActiveSpan();
      if (!span) {
        return {};
      }
      const ctx = span.spanContext();
      return {
        traceId: ctx.traceId,
        spanId: ctx.spanId,
      };
    },
  };

  return options.destination ? pino(pinoOptions, options.destination) : pino(pinoOptions);
}
