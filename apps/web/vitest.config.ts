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
        // `edge/` is the Pages Function proxy; `functions/` only wires it to the Pages router.
        // `config/` holds the `_headers` parser shared by `vite preview` and the tests.
        include: ['src/**/*.{ts,tsx}', 'edge/**/*.ts', 'config/**/*.ts'],
        exclude: [
          'src/main.tsx',
          '**/*.d.ts',
          '**/*.spec.{ts,tsx}',
          // Translation files are data, not logic.
          'src/**/locales/**',
          'src/i18n/**',
          'src/features/*/i18n/**',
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
