import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/app/App';
import { I18nProvider } from '../../src/core/i18n/i18n-context';
import { messages } from '../../src/i18n/messages';

// The real routes are tested elsewhere; here the router only shows a domain error, so the test proves
// that `App` itself (not a test helper) gives core the baseball error texts.
vi.mock('../../src/app/router', async () => {
  // `createElement` instead of JSX: the mock factory is hoisted above the JSX runtime import.
  const { createElement } = await import('react');
  const { createMemoryRouter } = await import('react-router');
  const { ApiError } = await import('../../src/core/http/api-error');
  const { ErrorAlert } = await import('../../src/core/ui/ErrorAlert');
  const error = new ApiError({ status: 409, code: 'TEAM_SLUG_TAKEN' });
  return {
    router: createMemoryRouter([{ path: '/', element: createElement(ErrorAlert, { error }) }]),
  };
});

describe('App error texts', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
  });

  it('shows the text of a baseball error code with only the i18n provider around it, as in main.tsx', async () => {
    render(
      <I18nProvider messages={messages} initialLocale="es">
        <App />
      </I18nProvider>,
    );

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(messages.es.baseballErrors.TEAM_SLUG_TAKEN);
  });
});
