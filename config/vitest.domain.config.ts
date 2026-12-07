import { defineConfig } from 'vitest/config';

// Usado só pelo Stryker: roda os specs do domínio puro (sem Angular, sem DOM), rápido o bastante para mutação.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/app/core/domain/**/*.spec.ts'],
  },
});
