import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Tests import describe/it/expect from 'vitest' explicitly, like the web app.
    globals: false,
    include: ['test/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: ['**/*.d.ts'],
      thresholds: {
        lines: 70,
        statements: 70,
        functions: 69,
        branches: 60,
      },
    },
  },
});
