import { BASEBALL_ERROR_CODES } from '@baseball-tournaments/contracts/baseball';
import { defineErrorCodes } from '../../common/errors/domain-error-codes';

/**
 * Error codes of the baseball domain, checked at module load and typed as `DomainErrorCode`s so
 * `AppError` accepts them (ADR 0012). The values are the same strings as the contracts'
 * `BASEBALL_ERROR_CODES`, which the web translates.
 */
export const BASEBALL_ERRORS = defineErrorCodes(BASEBALL_ERROR_CODES);
