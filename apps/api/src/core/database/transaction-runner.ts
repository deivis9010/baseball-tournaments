import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { ClientSession, Connection } from 'mongoose';

/**
 * Runs a unit of work in one MongoDB transaction on the app's connection. A service passes the
 * `session` it receives to every write (and to the reads that must see those writes), for example a
 * change and its audit log entry: both are committed together or neither is.
 *
 * It uses Mongoose's `connection.transaction`, which commits when `work` resolves, aborts and rethrows
 * when it rejects, and retries the whole `work` on transient transaction errors (so `work` must not
 * have side effects outside the database). An `AppError` thrown inside aborts the transaction too.
 *
 * Provide it in the module that needs it; it only depends on the default connection.
 */
@Injectable()
export class TransactionRunner {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  run<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    return this.connection.transaction(work);
  }
}
