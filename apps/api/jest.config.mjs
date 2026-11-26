// @ts-check
// Plain ESM config so Jest does not need ts-node to read it.

/** @type {import('jest').Config} */
const config = {
  rootDir: '.',
  testEnvironment: 'node',
  // Provides the required environment variables to every test, so no .env file is needed.
  setupFiles: ['<rootDir>/test/helpers/set-test-env.ts'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  testMatch: ['<rootDir>/test/**/*.spec.ts', '<rootDir>/test/**/*.e2e-spec.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts'],
  coverageDirectory: 'coverage',
  coverageThreshold: {
    global: { lines: 70, statements: 70, functions: 69, branches: 60 },
  },
};

export default config;
