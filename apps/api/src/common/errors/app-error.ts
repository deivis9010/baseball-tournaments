import type { ErrorCode, ErrorDetails } from '@baseball-tournaments/contracts/core';
import type { DomainErrorCode } from './domain-error-codes';

/**
 * Error that services throw to stop an operation with a stable code. It does not extend Nest's
 * `HttpException`, so business code does not depend on the HTTP framework; the global filter turns
 * it into the error body `{ code, message?, details? }` with `status`. The code is a core `ErrorCode`
 * or a `DomainErrorCode` declared with `defineErrorCodes`; a plain string literal does not type-check.
 */
export class AppError extends Error {
  override readonly name = 'AppError';

  constructor(
    readonly code: ErrorCode | DomainErrorCode,
    readonly status: number,
    readonly details?: ErrorDetails,
    message?: string,
  ) {
    super(message ?? '');
    // Keeps `instanceof AppError` working for subclasses whatever the compilation target.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
