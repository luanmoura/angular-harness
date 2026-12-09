import { defineConfig } from 'vitest/config';

// Used only by Stryker: runs the pure domain specs (no Angular, no DOM), fast enough for mutation.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/app/core/domain/**/*.spec.ts'],
  },
});
