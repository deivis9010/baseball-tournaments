import type { MongooseModuleFactoryOptions } from '@nestjs/mongoose';
import type { Connection, Schema } from 'mongoose';
import type { AppConfigService } from '../config/app-config.service';
import { logConnectionEvents } from './connection-events';

/** How long the driver looks for a reachable server before an operation (or the startup) fails. */
export const SERVER_SELECTION_TIMEOUT_MS = 5_000;
/** Connection attempts at startup before the app gives up (Nest's default is 9). */
export const CONNECT_RETRY_ATTEMPTS = 3;
/** Pause between two startup connection attempts. */
export const CONNECT_RETRY_DELAY_MS = 1_000;

/**
 * `strictQuery` of every schema compiled on the connection. `'throw'` instead of `true`: `true`
 * silently drops filter keys that are not in the schema, so a typo such as
 * `deleteMany({ tournamnetId })` would match every document; `'throw'` rejects the query instead
 * (fail closed).
 */
export const STRICT_QUERY_MODE = 'throw';

type DatabaseConfig = Pick<AppConfigService, 'mongodbUri' | 'nodeEnv'>;

/**
 * Connection options a special context may change (see `MONGOOSE_CONNECTION_OVERRIDES`). Only these
 * two: the protections of `buildMongooseOptions` can never be turned off this way.
 */
export interface MongooseConnectionOverrides {
  /** Whether compiling a model creates its missing (empty) collection. */
  readonly autoCreate?: boolean;
  /** Whether compiling a model builds its schema indexes. */
  readonly autoIndex?: boolean;
}

/**
 * Optional provider of `MongooseConnectionOverrides`, read by `DatabaseModule`. The API never
 * provides it; the `sync-indexes` command does (`IndexSyncModule`), so that compiling the models
 * writes nothing and its diff mode is truly read-only.
 */
export const MONGOOSE_CONNECTION_OVERRIDES = Symbol('MONGOOSE_CONNECTION_OVERRIDES');

/**
 * Options of the app's Mongoose connection (`MongooseModule.forRootAsync`). Both protections are
 * scoped to this connection, not set on the global `mongoose` object, so they hold for the
 * connection Nest creates and do not depend on import order:
 *
 * - `sanitizeFilter: true` (connection option, stored in `connection.config`): any nested object of
 *   a filter with a `$` key is wrapped in `$eq`, so `{ name: { $gt: '' } }` coming from input looks
 *   for that literal object; a top-level `$where`/`$expr` throws. Repositories that need a real
 *   operator built by our code wrap it with `mongoose.trusted()`. This replaces express-mongo-sanitize.
 * - `strictQuery`: a connection plugin sets it on every schema when its model is compiled on this
 *   connection (`MongooseModule.forFeature`). A global `mongoose.set('strictQuery')` would only
 *   reach schemas created after it runs, which depends on the order modules are imported.
 *
 * Indexes: `autoIndex` is off in production. With it on, every model builds its schema indexes when
 * the app starts; a unique index that fails to build (duplicates already stored) only emits an
 * `error` event and the app keeps serving without the rule, and the builds slow down cold starts.
 * Nor does the app call `syncIndexes` at startup: during a deploy the old instance still serves, and
 * the new one would drop indexes it still uses. In production the owner runs the explicit
 * `sync-indexes` command instead (docs/guides/admin-commands.md), which shows the differences and
 * applies them only with `--apply`, failing visibly. Development and tests keep `autoIndex` on.
 * `overrides` (`MONGOOSE_CONNECTION_OVERRIDES`) can change `autoIndex` and `autoCreate` for a special
 * context such as that command; the API passes none.
 *
 * Startup: the first connection is awaited while the app initializes. With MongoDB unreachable,
 * each attempt fails after `SERVER_SELECTION_TIMEOUT_MS` and is retried `CONNECT_RETRY_ATTEMPTS`
 * times, `CONNECT_RETRY_DELAY_MS` apart (about 17 s in total); then `init`/`listen` rejects and the
 * process exits, so the platform restarts it (fail fast, never serve requests without a database).
 * Once connected, the driver reconnects by itself after an outage; meanwhile queries fail after the
 * server selection timeout. The health endpoint reports the connection state, and
 * `logConnectionEvents` logs every change of it.
 */
export function buildMongooseOptions(
  config: DatabaseConfig,
  overrides: MongooseConnectionOverrides = {},
): MongooseModuleFactoryOptions {
  return {
    uri: config.mongodbUri,
    sanitizeFilter: true,
    autoIndex: overrides.autoIndex ?? config.nodeEnv !== 'production',
    ...(overrides.autoCreate === undefined ? {} : { autoCreate: overrides.autoCreate }),
    serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
    retryAttempts: CONNECT_RETRY_ATTEMPTS,
    retryDelay: CONNECT_RETRY_DELAY_MS,
    onConnectionCreate: (connection) => {
      enforceStrictQuery(connection);
      logConnectionEvents(connection);
    },
  };
}

/** Registers the plugin that sets `strictQuery` on every schema compiled on `connection`. */
export function enforceStrictQuery(connection: Connection): void {
  connection.plugin((schema: Schema) => {
    schema.set('strictQuery', STRICT_QUERY_MODE);
  });
}
