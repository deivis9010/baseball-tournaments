// Jest global setup of the `db` project (integration and e2e tests): runs once per `jest` run, in
// the main process, before any worker starts. Unit tests are another project, so they never
// start MongoDB.
import type { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { startMongoMemoryReplSet } from './helpers/mongo-memory';
import { MONGODB_MEMORY_URI_VAR, MONGODB_TEST_URI_VAR, nonEmptyEnv } from './helpers/mongo-test-env';

/** Global setup and teardown share `globalThis`; nothing else does (workers are other processes). */
export const replSetHolder = globalThis as typeof globalThis & { mongoMemoryReplSet?: MongoMemoryReplSet };

export default async function globalSetup(): Promise<void> {
  // With a real MongoDB configured, the in-memory server is neither downloaded nor started.
  if (nonEmptyEnv(MONGODB_TEST_URI_VAR) !== undefined) return;

  const replSet = await startMongoMemoryReplSet();
  replSetHolder.mongoMemoryReplSet = replSet;
  process.env[MONGODB_MEMORY_URI_VAR] = replSet.getUri();
}
