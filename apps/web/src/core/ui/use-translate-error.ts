import { use, useCallback } from 'react';

import { translateError } from '../http/translate-error';
import { useTranslation } from '../i18n/use-translation';
import { ErrorTextContext } from './error-text-context';

/**
 * Returns a function that turns any thrown value into its translated text, with the core texts and
 * the app's domain texts (`ErrorTextProvider`, optional). Must be used inside `I18nProvider`.
 */
export function useTranslateError(): (error: unknown) => string {
  const { t } = useTranslation();
  const resolveDomainText = use(ErrorTextContext) ?? undefined;
  return useCallback((error: unknown) => translateError(error, t, resolveDomainText), [t, resolveDomainText]);
}
