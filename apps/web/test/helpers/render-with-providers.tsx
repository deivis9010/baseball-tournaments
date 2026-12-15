import { render } from '@testing-library/react';
import type { RenderOptions, RenderResult } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

import { baseballErrorText } from '../../src/app/error-texts';
import type { ErrorTextResolver } from '../../src/core/http/translate-error';
import { I18nProvider } from '../../src/core/i18n/i18n-context';
import type { Locale } from '../../src/core/i18n/types';
import type { SessionController } from '../../src/core/session/session-controller';
import { SessionProvider } from '../../src/core/session/SessionProvider';
import { ErrorTextProvider } from '../../src/core/ui/ErrorTextProvider';
import { messages } from '../../src/i18n/messages';
import { createFakeSession } from './fake-session';

/** Options of `renderWithProviders`. It will grow with the app providers (for example `route`). */
export interface RenderWithProvidersOptions extends Omit<RenderOptions, 'wrapper'> {
  /** UI language of the test. Defaults to Spanish, so tests do not depend on the browser or storage. */
  locale?: Locale;
  /** Session of the test. Defaults to a fake one without a session (anonymous after its boot). */
  session?: SessionController;
  /** Texts of the domain error codes. Defaults to the app's (`baseballErrorText`), as in `App`. */
  errorTexts?: ErrorTextResolver;
}

/**
 * Renders a component inside the providers the app uses (i18n with the app messages, the domain error
 * texts and the session).
 * Tests call this helper so that adding a provider does not touch every test.
 */
export function renderWithProviders(
  ui: ReactElement,
  {
    locale = 'es',
    session = createFakeSession().controller,
    errorTexts = baseballErrorText,
    ...options
  }: RenderWithProvidersOptions = {},
): RenderResult {
  function Providers({ children }: { children: ReactNode }) {
    return (
      <I18nProvider messages={messages} initialLocale={locale}>
        <ErrorTextProvider resolve={errorTexts}>
          <SessionProvider controller={session}>{children}</SessionProvider>
        </ErrorTextProvider>
      </I18nProvider>
    );
  }

  return render(ui, { ...options, wrapper: Providers });
}
