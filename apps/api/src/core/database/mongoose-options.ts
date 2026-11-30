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

type DatabaseConfig = Pick<AppConfigService, 'mongodbUri'>;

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
 * Startup: the first connection is awaited while the app initializes. With MongoDB unreachable,
 * each attempt fails after `SERVER_SELECTION_TIMEOUT_MS` and is retried `CONNECT_RETRY_ATTEMPTS`
 * times, `CONNECT_RETRY_DELAY_MS` apart (about 17 s in total); then `init`/`listen` rejects and the
 * process exits, so the platform restarts it (fail fast, never serve requests without a database).
 * Once connected, the driver reconnects by itself after an outage; meanwhile queries fail after the
 * server selection timeout. The health endpoint reports the connection state, and
 * `logConnectionEvents` logs every change of it.
 */
export function buildMongooseOptions(config: DatabaseConfig): MongooseModuleFactoryOptions {
  return {
    uri: config.mongodbUri,
    sanitizeFilter: true,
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
