import { MongoMemoryReplSet } from 'mongodb-memory-server-core';

/**
 * MongoDB binary of the in-memory server. Same major/minor as the Docker image of
 * docker-compose.yml (`mongo:8.2`), so tests and development run the same server.
 * Change both together.
 *
 * The binary is downloaded on the first run and cached in `~/.cache/mongodb-binaries` (outside
 * `node_modules`, so `npm ci` keeps it); later runs work offline. `MONGOMS_DOWNLOAD_DIR` moves the
 * cache; CI sets it and caches the folder between runs (.github/workflows/ci.yml).
 */
export const MONGO_BINARY_VERSION = '8.2.6';

/** Name of the replica set, the same as the Docker one, so transactions behave alike. */
export const REPLICA_SET_NAME = 'rs0';

/**
 * Starts a one-member replica set (transactions need a replica set) with wiredTiger, the storage
 * engine of production. Data lives in a temporary folder removed by `stopMongoMemoryReplSet`.
 */
export async function startMongoMemoryReplSet(): Promise<MongoMemoryReplSet> {
  return MongoMemoryReplSet.create({
    binary: { version: MONGO_BINARY_VERSION },
    replSet: { count: 1, name: REPLICA_SET_NAME, storageEngine: 'wiredTiger' },
  });
}

export async function stopMongoMemoryReplSet(replSet: MongoMemoryReplSet): Promise<void> {
  await replSet.stop({ doCleanup: true, force: true });
}
