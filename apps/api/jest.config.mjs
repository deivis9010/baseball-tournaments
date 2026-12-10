// @ts-check
// Plain ESM config so Jest does not need ts-node to read it.

/** Options shared by both projects. */
const shared = {
  rootDir: import.meta.dirname,
  testEnvironment: 'node',
  // Provides the required environment variables to every test, so no .env file is needed.
  setupFiles: ['<rootDir>/test/helpers/set-test-env.ts'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
};

/** @type {import('jest').Config} */
const config = {
  rootDir: '.',
  // Two projects so only the tests that need MongoDB start it: Jest runs a project's global setup
  // only when at least one of its tests is selected (`npm run test:unit` never starts MongoDB).
  projects: [
    { ...shared, displayName: 'unit', testMatch: ['<rootDir>/test/unit/**/*.spec.ts'] },
    {
      ...shared,
      displayName: 'db',
      testMatch: ['<rootDir>/test/integration/**/*.spec.ts', '<rootDir>/test/e2e/**/*.e2e-spec.ts'],
      // Starts one in-memory replica set for the whole run (unless MONGODB_TEST_URI is set).
      globalSetup: '<rootDir>/test/global-setup.ts',
      globalTeardown: '<rootDir>/test/global-teardown.ts',
    },
  ],
  // Building the app connects to MongoDB, slower than a unit test. A global option: Jest ignores
  // `testTimeout` inside a project, so set there it silently fell back to 5 s.
  testTimeout: 20_000,
  // Entry points only wire the process (argv, env, exit code); their logic lives in tested functions.
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts', '!src/seed.ts', '!src/password-link.ts', '!src/sync-indexes.ts'],
  coverageDirectory: 'coverage',
  coverageThreshold: {
    global: { lines: 70, statements: 70, functions: 69, branches: 60 },
  },
};

export default config;
