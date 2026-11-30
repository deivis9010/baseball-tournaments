import { readStoredLocale } from './locale-storage';
import { DEFAULT_LOCALE, isLocale, type Locale } from './types';

/** Maps a BCP 47 tag to a supported locale by its primary subtag: `en-US` gives `en`. */
export function matchLocale(tag: string): Locale | null {
  const primary = tag.split('-')[0]?.toLowerCase();
  return isLocale(primary) ? primary : null;
}

/**
 * The browser language fields `detectLocale` reads. Both are optional: old WebViews may not
 * have `languages`, so it falls back to `language`.
 */
export type BrowserLanguages = Partial<Pick<Navigator, 'languages' | 'language'>>;

/**
 * Picks the UI language: the stored choice, then the first supported browser language,
 * then the default (Spanish).
 */
export function detectLocale(browser: BrowserLanguages = navigator): Locale {
  const stored = readStoredLocale();
  if (stored) {
    return stored;
  }
  const tags = browser.languages ?? (browser.language ? [browser.language] : []);
  for (const tag of tags) {
    const match = matchLocale(tag);
    if (match) {
      return match;
    }
  }
  return DEFAULT_LOCALE;
}
