import { describe, expect, it } from 'vitest';
import { z, loadConfig, ConfigValidationError, assertDevFlagSafe } from '../src/index.js';

describe('@stratum/config', () => {
  it('parses valid config with defaults', () => {
    const Schema = z.object({
      PORT: z.coerce.number().int().default(2002),
      SECRET: z.string().min(1),
    });
    const cfg = loadConfig(Schema, { SECRET: 'supersecret' });
    expect(cfg.PORT).toBe(2002);
    expect(cfg.SECRET).toBe('supersecret');
  });

  it('throws ConfigValidationError without leaking secret values', () => {
    const Schema = z.object({
      JWT_SECRET_KEY: z.string().min(32),
    });
    let caught: unknown;
    try {
      loadConfig(Schema, { JWT_SECRET_KEY: 'too_short_leaked_value' });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ConfigValidationError);
    expect((caught as Error).message).not.toContain('too_short_leaked_value');
  });

  it('enforces D1 dev flag refusal in production', () => {
    expect(() => assertDevFlagSafe('ENABLE_DEV_SANDBOX', true, 'production')).toThrow(/D1/);
    expect(() => assertDevFlagSafe('ENABLE_DEV_SANDBOX', false, 'production')).not.toThrow();
    expect(() => assertDevFlagSafe('ENABLE_DEV_SANDBOX', true, 'development')).not.toThrow();
  });
});
