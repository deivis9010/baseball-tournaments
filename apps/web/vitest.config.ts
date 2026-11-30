import { defineConfig, mergeConfig } from 'vitest/config';

import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      // Tests import describe/it/expect from 'vitest' explicitly, like '@jest/globals' in the API.
      globals: false,
      include: ['test/**/*.spec.{ts,tsx}'],
      setupFiles: ['./test/setup.ts'],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'lcov'],
        include: ['src/**/*.{ts,tsx}'],
        exclude: [
          'src/main.tsx',
          '**/*.d.ts',
          '**/*.spec.{ts,tsx}',
          // Translation files are data, not logic.
          'src/**/locales/**',
          'src/i18n/**',
        ],
        thresholds: {
          lines: 70,
          statements: 70,
          functions: 69,
          branches: 60,
        },
      },
    },
  }),
);
