import { describe, expect, it } from 'vitest';
import { normalizeHeaders, parseRetryCount, RETRY_HEADER } from '../src/index.js';

describe('@stratum/messaging', () => {
  it('normalizes Buffer and string Kafka headers', () => {
    const out = normalizeHeaders({
      traceparent: Buffer.from('00-abc-def-01', 'utf8'),
      [RETRY_HEADER]: '2',
      empty: undefined,
    });
    expect(out).toEqual({
      traceparent: '00-abc-def-01',
      [RETRY_HEADER]: '2',
    });
    expect(parseRetryCount(out)).toBe(2);
    expect(parseRetryCount({})).toBe(0);
  });
});
