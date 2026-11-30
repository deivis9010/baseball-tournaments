import { render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../../../src/core/i18n/i18n-context';
import { LOCALE_STORAGE_KEY } from '../../../src/core/i18n/locale-storage';
import type { Locale, TranslationKey } from '../../../src/core/i18n/types';
import { useTranslation } from '../../../src/core/i18n/use-translation';
import { messages } from '../../../src/i18n/messages';

/** Shows a translated text and offers a button to switch to another locale. */
function LanguageProbe({ translationKey, switchTo }: { translationKey: TranslationKey; switchTo: Locale }) {
  const { t, setLocale } = useTranslation();

  return (
    <>
      <p>{t(translationKey)}</p>
      <button
        type="button"
        onClick={() => {
          setLocale(switchTo);
        }}
      >
        switch
      </button>
    </>
  );
}

function renderProbe(initialLocale: Locale, translationKey: TranslationKey = 'language.label') {
  return render(
    <I18nProvider messages={messages} initialLocale={initialLocale}>
      <LanguageProbe translationKey={translationKey} switchTo={initialLocale === 'es' ? 'en' : 'es'} />
    </I18nProvider>,
  );
}

describe('I18nProvider', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
    vi.restoreAllMocks();
  });

  it('translates a key in the active locale', () => {
    renderProbe('en');

    const text = screen.getByText('Language');

    expect(text).toBeInTheDocument();
  });

  it('sets the html lang attribute to the active locale', () => {
    renderProbe('en');

    const lang = document.documentElement.lang;

    expect(lang).toBe('en');
  });

  it('updates the text and the html lang attribute when the locale changes', async () => {
    renderProbe('es');

    await userEvent.click(screen.getByRole('button', { name: 'switch' }));

    expect(screen.getByText('Language')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });

  it('persists the chosen locale', async () => {
    renderProbe('es');

    await userEvent.click(screen.getByRole('button', { name: 'switch' }));

    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
  });

  it('keeps working when the chosen locale cannot be stored', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    renderProbe('es');

    await userEvent.click(screen.getByRole('button', { name: 'switch' }));

    expect(document.documentElement.lang).toBe('en');
  });

  it('detects the locale when no initial locale is given', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en');

    render(
      <I18nProvider messages={messages}>
        <LanguageProbe translationKey="language.label" switchTo="es" />
      </I18nProvider>,
    );

    expect(screen.getByText('Language')).toBeInTheDocument();
  });

  it('returns the key when it does not exist', () => {
    const unknownKey = 'unknown.text' as string as TranslationKey;

    renderProbe('es', unknownKey);

    expect(screen.getByText('unknown.text')).toBeInTheDocument();
  });
});

describe('useTranslation', () => {
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <I18nProvider messages={messages} initialLocale="es">
        {children}
      </I18nProvider>
    );
  }

  it('keeps setLocale and t stable while the locale does not change', () => {
    const { result, rerender } = renderHook(() => useTranslation(), { wrapper });
    const first = result.current;

    rerender();

    expect(result.current.setLocale).toBe(first.setLocale);
    expect(result.current.t).toBe(first.t);
    expect(result.current).toBe(first);
  });

  it('throws when used outside an I18nProvider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const renderOutside = () => render(<LanguageProbe translationKey="language.label" switchTo="es" />);

    expect(renderOutside).toThrow('useTranslation must be used inside an I18nProvider.');
  });
});
