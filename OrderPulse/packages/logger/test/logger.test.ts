import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/index.js';

describe('@stratum/logger', () => {
  it('redacts sensitive fields and includes service name', () => {
    const lines: string[] = [];
    const dest = new Writable({
      write(chunk, _enc, cb) {
        lines.push(chunk.toString('utf8'));
        cb();
      },
    });

    const logger = createLogger({ service: 'test-svc', level: 'info', destination: dest });
    logger.info(
      {
        orderId: '42',
        otp: '123456',
        accessToken: 'jwt-secret-token',
        nested: { password: 'pw', secret: 'sec' },
      },
      'user event',
    );

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(parsed['service']).toBe('test-svc');
    expect(parsed['orderId']).toBe('42');
    expect(parsed['otp']).toBe('[REDACTED]');
    expect(parsed['accessToken']).toBe('[REDACTED]');
    expect(parsed['nested']).toEqual({ password: '[REDACTED]', secret: '[REDACTED]' });
  });
});
