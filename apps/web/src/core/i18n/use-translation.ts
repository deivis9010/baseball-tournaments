import { use } from 'react';

import { I18nContext, type I18nContextValue } from './i18n-context';

/** Returns the active locale, `setLocale` and `t`. Must be used inside `I18nProvider`. */
export function useTranslation(): I18nContextValue {
  const context = use(I18nContext);
  if (!context) {
    throw new Error('useTranslation must be used inside an I18nProvider.');
  }
  return context;
}
