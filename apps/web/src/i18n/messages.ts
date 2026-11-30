import type { Locale } from '../core/i18n/types';
import { en } from './en';
import { es, type Messages } from './es';

/** Messages per locale, passed to `I18nProvider`. */
export const messages: Readonly<Record<Locale, Messages>> = { es, en };

// Registers the app messages so `t()` only accepts existing keys, in core code too.
declare module '../core/i18n/types' {
  interface I18nRegister {
    messages: Messages;
  }
}
