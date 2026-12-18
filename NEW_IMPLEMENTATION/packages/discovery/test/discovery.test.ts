import { describe, expect, it } from 'vitest';
import { normalizeConsulBaseUrl } from '../src/index.js';

describe('@stratum/discovery', () => {
  it('normalizes consul addresses with or without scheme', () => {
    expect(normalizeConsulBaseUrl('consul:8500')).toBe('http://consul:8500');
    expect(normalizeConsulBaseUrl('http://127.0.0.1:8500/')).toBe('http://127.0.0.1:8500');
  });
});
