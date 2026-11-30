import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { translateError } from '../../../src/core/http/translate-error';
import { I18nProvider } from '../../../src/core/i18n/i18n-context';
import type { TranslateFunction } from '../../../src/core/i18n/types';
import { useTranslation } from '../../../src/core/i18n/use-translation';
import { messages } from '../../../src/i18n/messages';

function spanishT(): TranslateFunction {
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <I18nProvider messages={messages} initialLocale="es">
        {children}
      </I18nProvider>
    );
  }
  return renderHook(() => useTranslation(), { wrapper: Wrapper }).result.current.t;
}

describe('translateError', () => {
  it('shows the text of a known code', () => {
    const t = spanishT();

    const text = translateError(new ApiError({ status: 403, code: 'FORBIDDEN' }), t);

    expect(text).toBe(messages.es.errors.FORBIDDEN);
  });

  it('shows the generic text for a code the web does not know', () => {
    const t = spanishT();

    const text = translateError(new ApiError({ status: 409, code: 'ROSTER_DEADLINE_PASSED' }), t);

    expect(text).toBe(messages.es.errors.UNKNOWN);
  });

  it.each([
    ['a plain Error', new Error('boom')],
    ['a string', 'boom'],
    ['undefined', undefined],
  ])('shows the generic text for %s', (_label: string, error: unknown) => {
    const t = spanishT();

    const text = translateError(error, t);

    expect(text).toBe(messages.es.errors.UNKNOWN);
  });
});
