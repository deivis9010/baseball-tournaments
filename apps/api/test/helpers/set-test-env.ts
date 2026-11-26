// Jest setup file (runs before each test file is loaded). Every variable of the API schema is
// assigned explicitly with `=`, so the shell environment cannot change the result of a test
// (the local env file is ignored too when NODE_ENV is `test`).
//
// MONGODB_TEST_URI is the only opt-in switch: when set and non-empty, tests use that MongoDB
// (for example the Docker replica set) instead of the default. It is test-only; the app never reads it.
const DEFAULT_TEST_MONGODB_URI = 'mongodb://localhost:27017/baseball-tournaments-test?replicaSet=rs0';
const mongodbTestUri = process.env.MONGODB_TEST_URI;

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI =
  mongodbTestUri !== undefined && mongodbTestUri !== '' ? mongodbTestUri : DEFAULT_TEST_MONGODB_URI;
process.env.PORT = '3000';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.RATE_LIMIT_TTL_MS = '60000';
process.env.RATE_LIMIT_LIMIT = '100';
process.env.LOG_LEVEL = 'silent';
process.env.TRUST_PROXY = 'false';
