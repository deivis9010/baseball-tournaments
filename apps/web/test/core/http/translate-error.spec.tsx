import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { translateError, type ErrorTextResolver } from '../../../src/core/http/translate-error';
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

const teamResolver: ErrorTextResolver = (code) =>
  code === 'TEAM_SLUG_TAKEN' ? 'baseballErrors.TEAM_SLUG_TAKEN' : undefined;

describe('translateError', () => {
  it('interpolates the params of a domain text', () => {
    const t = spanishT();
    const resolver: ErrorTextResolver = () => ({ key: 'baseballErrors.GAME_UMPIRES_INVALID', params: { max: 7 } });

    const text = translateError(new ApiError({ status: 400, code: 'GAME_UMPIRES_INVALID' }), t, resolver);

    expect(text).toBe('Revisa los árbitros: elige hasta 7 y no repitas a ninguno.');
  });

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

  it('shows the text of a client-only code', () => {
    const t = spanishT();

    const text = translateError(new ApiError({ status: 0, code: 'NETWORK_ERROR' }), t, teamResolver);

    expect(text).toBe(messages.es.errors.NETWORK_ERROR);
  });

  it('shows the domain text the resolver gives for a domain code', () => {
    const t = spanishT();

    const text = translateError(new ApiError({ status: 409, code: 'TEAM_SLUG_TAKEN' }), t, teamResolver);

    expect(text).toBe(messages.es.baseballErrors.TEAM_SLUG_TAKEN);
  });

  it('prefers the core text over the resolver for a core code', () => {
    const t = spanishT();
    const greedyResolver: ErrorTextResolver = () => 'baseballErrors.TEAM_NOT_FOUND';

    const text = translateError(new ApiError({ status: 403, code: 'FORBIDDEN' }), t, greedyResolver);

    expect(text).toBe(messages.es.errors.FORBIDDEN);
  });

  it('shows the generic text for a code the resolver does not know', () => {
    const t = spanishT();

    const text = translateError(new ApiError({ status: 409, code: 'ROSTER_DEADLINE_PASSED' }), t, teamResolver);

    expect(text).toBe(messages.es.errors.UNKNOWN);
  });

  it('shows the generic text for a domain code when no resolver is given', () => {
    const t = spanishT();

    const text = translateError(new ApiError({ status: 409, code: 'TEAM_SLUG_TAKEN' }), t);

    expect(text).toBe(messages.es.errors.UNKNOWN);
  });
});
