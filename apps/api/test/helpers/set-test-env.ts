// Jest setup file (runs before each test file is loaded). Every variable of the API schema is
// assigned explicitly with `=`, so the shell environment cannot change the result of a test
// (the local env file is ignored too when NODE_ENV is `test`).
//
// MongoDB, in order of preference:
//   1. MONGODB_TEST_URI, when set and non-empty (for example the Docker replica set). It is the only
//      opt-in switch and test-only; the app never reads it.
//   2. The in-memory replica set started by `test/global-setup.ts` (integration and e2e tests).
//   3. A fixed URI that is never connected to: unit tests only need a valid config.
// Each test file gets a database of its own (random suffix), so suites never see each other's
// data, even when they run in parallel against the same server.
import { randomUUID } from 'node:crypto';
import { MONGODB_MEMORY_URI_VAR, MONGODB_TEST_URI_VAR, nonEmptyEnv, withDatabaseName } from './mongo-test-env';

const UNUSED_TEST_MONGODB_URI = 'mongodb://localhost:27019/?replicaSet=rs0';
const mongodbUri = nonEmptyEnv(MONGODB_TEST_URI_VAR) ?? nonEmptyEnv(MONGODB_MEMORY_URI_VAR) ?? UNUSED_TEST_MONGODB_URI;

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = withDatabaseName(mongodbUri, `baseball-tournaments-test-${randomUUID().slice(0, 8)}`);
process.env.PORT = '3000';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.RATE_LIMIT_TTL_MS = '60000';
process.env.RATE_LIMIT_LIMIT = '100';
process.env.LOG_LEVEL = 'silent';
process.env.TRUST_PROXY = 'false';
// Test-only, low-entropy fake secret (it only has to pass the 32-character minimum). Never a real key.
process.env.JWT_ACCESS_SECRET = 'test-only-fake-jwt-access-secret-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
process.env.JWT_ACCESS_TTL_SECONDS = '900';
process.env.REFRESH_TOKEN_IDLE_DAYS = '7';
process.env.REFRESH_TOKEN_MAX_DAYS = '30';
process.env.AUTH_COOKIE_SECURE = 'true';
process.env.LOGIN_MAX_ATTEMPTS = '5';
process.env.LOGIN_LOCKOUT_MINUTES = '15';
process.env.AUTH_RATE_LIMIT_LIMIT = '10';
process.env.AUTH_RATE_LIMIT_TTL_MS = '900000';
// Test-only, low-entropy fake keys of 32 bytes (readable text, base64 encoded). Never real keys, and
// not the change-me placeholders, so the tests that switch to production still start.
process.env.FIELD_ENCRYPTION_KEYS = `k1:${Buffer.from('test-only-fake-field-key-1-xxxxx').toString('base64')}`;
process.env.FIELD_ENCRYPTION_ACTIVE_KEY_ID = 'k1';
process.env.FIELD_FINGERPRINT_KEY = Buffer.from('test-only-fake-fingerprint-key-x').toString('base64');
