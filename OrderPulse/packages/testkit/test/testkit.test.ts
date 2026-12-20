import { describe, expect, it } from 'vitest';
import { waitFor } from '../src/index.js';

describe('@stratum/testkit', () => {
  it('waitFor resolves once predicate returns truthy', async () => {
    let count = 0;
    const result = await waitFor(
      async () => {
        count += 1;
        return count >= 2 ? 'ready' : null;
      },
      2000,
      10,
    );
    expect(result).toBe('ready');
  });
});
