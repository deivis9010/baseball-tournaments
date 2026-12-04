import { ERROR_CODES, type HealthDownDetails, type HealthResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { AppError } from '../../common/errors/app-error';
import { HEALTH_PING_TIMEOUT_MS } from './health.constants';

/** `ConnectionStates.connected` of Mongoose. */
const MONGO_CONNECTED = 1;

/** The part of the Mongoose `Connection` the health check uses (a real one satisfies it). */
export interface HealthConnection {
  readonly readyState: number;
  readonly db: { command(command: { ping: 1 }): Promise<unknown> } | undefined;
}

/** Body sent with the 503: which check failed, never why (no error message, host or URI). */
export const MONGO_DOWN_DETAILS = { checks: { mongo: 'down' } } as const satisfies HealthDownDetails;

/**
 * Reports whether the API can serve requests: MongoDB must be connected and answer a ping in
 * `HEALTH_PING_TIMEOUT_MS`.
 *
 * It uses the connection directly instead of a repository: a ping is not a query on any
 * collection, so there is no schema or data access to encapsulate.
 */
@Injectable()
export class HealthService {
  constructor(@InjectConnection() private readonly connection: HealthConnection) {}

  async check(): Promise<HealthResponse> {
    const { db, readyState } = this.connection;
    // Fail fast: while disconnected the driver would wait for server selection (seconds).
    if (readyState !== MONGO_CONNECTED || db === undefined) throw mongoDown();

    try {
      await withTimeout(db.command({ ping: 1 }), HEALTH_PING_TIMEOUT_MS);
    } catch {
      // The cause is dropped on purpose: driver errors carry hosts and URIs.
      throw mongoDown();
    }
    return { status: 'ok', checks: { mongo: 'up' } };
  }
}

function mongoDown(): AppError {
  return new AppError(ERROR_CODES.SERVICE_UNAVAILABLE, HttpStatus.SERVICE_UNAVAILABLE, MONGO_DOWN_DETAILS);
}

/** Rejects when `promise` takes longer than `ms`. The timer is always cleared, so none is left behind. */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error('timeout'));
    }, ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
