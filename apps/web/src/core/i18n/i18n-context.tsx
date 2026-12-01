import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { detectLocale } from './detect-locale';
import { interpolate } from './interpolate';
import { storeLocale } from './locale-storage';
import type { Locale, MessageTree, RegisteredMessages, TranslateFunction } from './types';

export interface I18nContextValue {
  locale: Locale;
  /** Changes the UI language and remembers the choice. */
  setLocale: (locale: Locale) => void;
  t: TranslateFunction;
}

export const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps {
  /** Messages per locale, composed by the app (core never imports them). */
  messages: Readonly<Record<Locale, RegisteredMessages>>;
  /** Locale to start with. When absent it is detected (stored choice, browser, default). */
  initialLocale?: Locale;
  children: ReactNode;
}

function lookup(tree: MessageTree, key: string): string | undefined {
  let node: string | MessageTree | undefined = tree;
  for (const part of key.split('.')) {
    if (node === undefined || typeof node === 'string') {
      return undefined;
    }
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

export function I18nProvider({ messages, initialLocale, children }: I18nProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(() => initialLocale ?? detectLocale());

  // Screen readers use <html lang> to pick the pronunciation.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    storeLocale(next);
    setLocaleState(next);
  }, []);

  const t = useCallback<TranslateFunction>(
    // A key missing at runtime (only possible through a cast) shows the key instead of failing.
    (key, params) => interpolate(lookup(messages[locale], key) ?? key, params),
    [messages, locale],
  );

  const value = useMemo<I18nContextValue>(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <I18nContext value={value}>{children}</I18nContext>;
}
