import { describe, expect, it } from 'vitest';
import { SERVICE_NAME } from '../src/index.js';

describe('notification workspace skeleton', () => {
  it('exports SERVICE_NAME', () => {
    expect(SERVICE_NAME).toBe('notification');
  });
});
