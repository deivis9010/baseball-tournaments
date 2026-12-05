import type { TranslateFunction } from '../i18n/types';
import { ApiError } from './api-error';
import { isKnownErrorCode } from './error-codes';

/**
 * Turns any thrown value into a user-friendly text. A known code shows `errors.<CODE>`; an unknown
 * code or any other value shows the generic `errors.UNKNOWN`. The server `message` is never used.
 */
export function translateError(error: unknown, t: TranslateFunction): string {
  if (error instanceof ApiError && isKnownErrorCode(error.code)) {
    // `errors.${WebErrorCode}` must be a registered key: a code without a text fails typecheck.
    return t(`errors.${error.code}`);
  }
  return t('errors.UNKNOWN');
}
