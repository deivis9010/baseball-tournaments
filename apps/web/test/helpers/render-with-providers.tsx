import { render } from '@testing-library/react';
import type { RenderOptions, RenderResult } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

import { I18nProvider } from '../../src/core/i18n/i18n-context';
import type { Locale } from '../../src/core/i18n/types';
import { messages } from '../../src/i18n/messages';

/** Options of `renderWithProviders`. It will grow with the app providers (for example `route`). */
export interface RenderWithProvidersOptions extends Omit<RenderOptions, 'wrapper'> {
  /** UI language of the test. Defaults to Spanish, so tests do not depend on the browser or storage. */
  locale?: Locale;
}

/**
 * Renders a component inside the providers the app uses (today: i18n with the app messages).
 * Tests call this helper so that adding a provider does not touch every test.
 */
export function renderWithProviders(
  ui: ReactElement,
  { locale = 'es', ...options }: RenderWithProvidersOptions = {},
): RenderResult {
  function Providers({ children }: { children: ReactNode }) {
    return (
      <I18nProvider messages={messages} initialLocale={locale}>
        {children}
      </I18nProvider>
    );
  }

  return render(ui, { ...options, wrapper: Providers });
}
