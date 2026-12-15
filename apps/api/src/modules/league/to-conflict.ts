import { HttpStatus } from '@nestjs/common';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import { AppError } from '../../common/errors/app-error';
import type { DomainErrorCode } from '../../common/errors/domain-error-codes';

/**
 * A 409 `AppError` with `code` when `error` is the repository's `DuplicateKeyError` (a unique index
 * violation), otherwise `error` as it is. Use it in a service's catch: `throw toConflict(error, code)`.
 */
export function toConflict(error: unknown, code: DomainErrorCode): unknown {
  return error instanceof DuplicateKeyError ? new AppError(code, HttpStatus.CONFLICT) : error;
}
