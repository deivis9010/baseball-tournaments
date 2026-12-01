import { isLocale, type Locale } from './types';

/** Key of the chosen language in `localStorage`. The locale is not sensitive data. */
export const LOCALE_STORAGE_KEY = 'locale';

/**
 * Reads the stored language. Returns `null` when there is none, when the value is not a
 * supported locale, or when storage is unavailable (it can throw, for example in private mode).
 */
export function readStoredLocale(): Locale | null {
  try {
    const value = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(value) ? value : null;
  } catch {
    return null;
  }
}

/** Stores the chosen language. Failing to store it only means it is not remembered. */
export function storeLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage unavailable: the choice lasts until the page is reloaded.
  }
}
