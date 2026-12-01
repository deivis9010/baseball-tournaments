import { afterEach, describe, expect, it, vi } from 'vitest';

import { detectLocale } from '../../../src/core/i18n/detect-locale';
import { LOCALE_STORAGE_KEY } from '../../../src/core/i18n/locale-storage';

function mockBrowserLanguages(languages: string[]): void {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
}

describe('detectLocale', () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('prefers a valid stored locale over the browser language', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    mockBrowserLanguages(['es-MX']);

    const locale = detectLocale();

    expect(locale).toBe('en');
  });

  it('ignores an unsupported stored value', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'fr');
    mockBrowserLanguages(['en-US']);

    const locale = detectLocale();

    expect(locale).toBe('en');
  });

  it('matches the browser language by its primary subtag', () => {
    mockBrowserLanguages(['en-US', 'es-MX']);

    const locale = detectLocale();

    expect(locale).toBe('en');
  });

  it('skips unsupported browser languages until one matches', () => {
    mockBrowserLanguages(['fr-FR', 'es-MX']);

    const locale = detectLocale();

    expect(locale).toBe('es');
  });

  it('falls back to Spanish when no browser language is supported', () => {
    mockBrowserLanguages(['de-DE', 'fr']);

    const locale = detectLocale();

    expect(locale).toBe('es');
  });

  it('still detects the locale when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    mockBrowserLanguages(['en-GB']);

    const locale = detectLocale();

    expect(locale).toBe('en');
  });

  it('falls back to Spanish when the browser reports no languages', () => {
    mockBrowserLanguages([]);

    const locale = detectLocale();

    expect(locale).toBe('es');
  });

  it('ignores a stored locale written with a different case', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'EN');
    mockBrowserLanguages(['es-MX']);

    const locale = detectLocale();

    expect(locale).toBe('es');
  });

  it('matches a browser language written in upper case', () => {
    mockBrowserLanguages(['EN-us']);

    const locale = detectLocale();

    expect(locale).toBe('en');
  });

  it('uses the single browser language when the list of languages is missing', () => {
    const browser = { language: 'en-US' };

    const locale = detectLocale(browser);

    expect(locale).toBe('en');
  });

  it('falls back to Spanish when the browser reports no language at all', () => {
    const browser = {};

    const locale = detectLocale(browser);

    expect(locale).toBe('es');
  });
});
