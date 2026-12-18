import { describe, expect, it } from 'vitest';
import { SERVICE_NAME } from '../src/index.js';

describe('gateway workspace skeleton', () => {
  it('exports SERVICE_NAME', () => {
    expect(SERVICE_NAME).toBe('gateway');
  });
});
