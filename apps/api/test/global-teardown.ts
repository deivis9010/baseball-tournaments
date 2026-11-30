// Jest global teardown of the `db` project: stops the in-memory replica set of `global-setup.ts`.
import { replSetHolder } from './global-setup';
import { stopMongoMemoryReplSet } from './helpers/mongo-memory';

export default async function globalTeardown(): Promise<void> {
  const replSet = replSetHolder.mongoMemoryReplSet;
  if (replSet === undefined) return;

  replSetHolder.mongoMemoryReplSet = undefined;
  await stopMongoMemoryReplSet(replSet);
}
