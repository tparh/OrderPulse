import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/test/**/*.integration.test.ts',
      'services/*/test/**/*.integration.test.ts',
    ],
    testTimeout: 120000,
    hookTimeout: 120000,
  },
});
