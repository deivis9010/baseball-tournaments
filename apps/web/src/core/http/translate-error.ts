import type { TranslateFunction, TranslationKey, TranslationParams } from '../i18n/types';
import { ApiError } from './api-error';
import { isKnownErrorCode } from './error-codes';

/** The text of a domain error code whose message interpolates values (for example a limit). */
export interface ErrorText {
  readonly key: TranslationKey;
  readonly params: TranslationParams;
}

/**
 * Gives the translation key of the text of a domain error code (or the key with its params), or
 * `undefined` when the app has no text for it. The app supplies it (ADR 0012), because domain codes belong to the domain and core
 * must not know them. Only the shape matches `RoleLabelResolver`: this one is delivered through
 * `ErrorTextProvider` (React context), not as a prop.
 */
export type ErrorTextResolver = (code: string) => TranslationKey | ErrorText | undefined;

/**
 * Turns any thrown value into a user-friendly text. A core code shows `errors.<CODE>`; any other
 * code asks `resolveDomainText`; a code nobody knows, or any other value, shows the generic
 * `errors.UNKNOWN`. The server `message` is never used.
 */
export function translateError(error: unknown, t: TranslateFunction, resolveDomainText?: ErrorTextResolver): string {
  if (!(error instanceof ApiError)) {
    return t('errors.UNKNOWN');
  }
  if (isKnownErrorCode(error.code)) {
    // `errors.${WebErrorCode}` must be a registered key: a code without a text fails typecheck.
    return t(`errors.${error.code}`);
  }
  const domainText = resolveDomainText?.(error.code);
  if (domainText === undefined) return t('errors.UNKNOWN');
  return typeof domainText === 'string' ? t(domainText) : t(domainText.key, domainText.params);
}
