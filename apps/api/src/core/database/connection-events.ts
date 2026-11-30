import { Logger } from '@nestjs/common';
import type { Connection } from 'mongoose';

const logger = new Logger('MongoDB');

/**
 * Logs the state changes of the app's MongoDB connection, so the console shows when the database is
 * connected, lost and back. Only host, port and database name are logged, never the URI (it may hold
 * credentials) or driver error messages (OWASP A09). A failed first connection is already logged by
 * `MongooseModule` with its retries.
 */
export function logConnectionEvents(connection: Connection): void {
  connection.on('connected', () => {
    logger.log(`Connected to ${describe(connection)}`);
  });
  connection.on('disconnected', () => {
    logger.warn(`Disconnected from ${describe(connection)}`);
  });
  connection.on('reconnected', () => {
    logger.log(`Reconnected to ${describe(connection)}`);
  });
}

function describe(connection: Connection): string {
  return `${connection.host}:${String(connection.port)}/${connection.name}`;
}
