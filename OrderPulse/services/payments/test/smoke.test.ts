import { describe, expect, it } from 'vitest';
import { SERVICE_NAME } from '../src/index.js';

describe('payments service', () => {
  it('exports Consul SERVICE_NAME matching Go payments/main.go', () => {
    expect(SERVICE_NAME).toBe('payment');
  });
});
