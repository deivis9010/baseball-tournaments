/**
 * Environment variables shared by the Jest global setup (`test/global-setup.ts`) and the per-file
 * setup (`test/helpers/set-test-env.ts`). It imports nothing, so the per-file setup does not load
 * mongodb-memory-server in every test file.
 */

/** Opt-in: a real MongoDB for the tests (for example the Docker replica set). */
export const MONGODB_TEST_URI_VAR = 'MONGODB_TEST_URI';

/**
 * Internal: URI of the in-memory replica set the global setup started. Jest starts its workers
 * after the global setup, and they inherit its environment, so every test file can read it.
 */
export const MONGODB_MEMORY_URI_VAR = 'JEST_MONGODB_MEMORY_URI';

/** The value of an environment variable, treating an empty value as unset. */
export function nonEmptyEnv(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === '' ? undefined : value;
}

/**
 * The URI with its database replaced by `dbName`, keeping hosts, credentials and options:
 * `mongodb://h1,h2/old?replicaSet=rs0` → `mongodb://h1,h2/<dbName>?replicaSet=rs0`. Works with
 * several hosts and `mongodb+srv`, which `URL` cannot parse.
 */
export function withDatabaseName(uri: string, dbName: string): string {
  const schemeEnd = uri.indexOf('://');
  if (schemeEnd === -1) throw new Error('Not a MongoDB URI');
  const queryStart = uri.indexOf('?', schemeEnd);
  const withoutQuery = queryStart === -1 ? uri : uri.slice(0, queryStart);
  const query = queryStart === -1 ? '' : uri.slice(queryStart);
  const pathStart = withoutQuery.indexOf('/', schemeEnd + 3);
  const hosts = pathStart === -1 ? withoutQuery : withoutQuery.slice(0, pathStart);
  return `${hosts}/${dbName}${query}`;
}
