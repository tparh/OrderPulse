import { z } from 'zod';

export class ConfigValidationError extends Error {
  readonly issues: ReadonlyArray<{ path: string; message: string }>;

  constructor(issues: ReadonlyArray<{ path: string; message: string }>) {
    const summary = issues.map((i) => `${i.path}: ${i.message}`).join('; ');
    super(`Configuration validation failed: ${summary}`);
    this.name = 'ConfigValidationError';
    this.issues = issues;
  }
}

/**
 * Validates `env` against a Zod schema and fails fast with ConfigValidationError.
 * Never includes raw environment values in the error message to prevent secret leakage.
 */
export function loadConfig<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  env: Record<string, string | undefined> = process.env,
): z.infer<TSchema> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => ({
      path: issue.path.join('.') || '<root>',
      message: issue.message,
    }));
    throw new ConfigValidationError(issues);
  }
  return result.data;
}

/**
 * Common base environment fields shared across STRATUM services.
 */
export const BaseServiceEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CONSUL_ADDR: z.string().min(1).default('consul:8500'),
  JAEGER_ADDR: z.string().min(1).default('jaeger:4318'),
});

/**
 * Enforces D1: dev-only flags (Dev Sandbox login, in-memory payment mock) MUST refuse
 * to start when NODE_ENV=production.
 */
export function assertDevFlagSafe(flagName: string, enabled: boolean, nodeEnv: string): void {
  if (enabled && nodeEnv === 'production') {
    throw new Error(
      `Security violation (D1): ${flagName} cannot be enabled when NODE_ENV=production`,
    );
  }
}

export { z };
