import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppErrorBoundary } from '../../src/app/AppErrorBoundary';
import type { Locale } from '../../src/core/i18n/types';
import { renderWithProviders } from '../helpers/render-with-providers';

const SECRET_MESSAGE = 'Cannot read properties of undefined (reading "internalField")';

function FailingPage(): never {
  throw new Error(SECRET_MESSAGE);
}

function renderFailingRoute(standalone: boolean, locale: Locale = 'es') {
  const router = createMemoryRouter([
    { path: '/', element: <FailingPage />, errorElement: <AppErrorBoundary standalone={standalone} /> },
  ]);

  return renderWithProviders(<RouterProvider router={router} />, { locale });
}

describe('AppErrorBoundary', () => {
  beforeEach(() => {
    // React reports the caught error to the console; it is expected here.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.title = '';
  });

  it('shows a generic text when a page fails to render', () => {
    renderFailingRoute(false);

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).toHaveTextContent('Algo salió mal');
  });

  it('never shows the error message', () => {
    renderFailingRoute(false);

    const message = screen.queryByText(SECRET_MESSAGE, { exact: false });

    expect(message).not.toBeInTheDocument();
  });

  it('offers to reload the page and to go home', () => {
    renderFailingRoute(false);

    const reload = screen.getByRole('button', { name: 'Recargar la página' });
    const home = screen.getByRole('link', { name: 'Ir al inicio' });

    expect(reload).toBeInTheDocument();
    expect(home).toHaveAttribute('href', '/');
  });

  it('reloads the page when the reload button is pressed', async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    const originalLocation = Object.getOwnPropertyDescriptor(window, 'location');
    // jsdom cannot reload, and its `location.reload` cannot be spied: replace the whole object.
    Object.defineProperty(window, 'location', { configurable: true, value: { reload } });
    renderFailingRoute(false);

    try {
      await user.click(screen.getByRole('button', { name: 'Recargar la página' }));
    } finally {
      if (originalLocation) {
        Object.defineProperty(window, 'location', originalLocation);
      }
    }

    expect(reload).toHaveBeenCalledOnce();
  });

  it('is translated to English', () => {
    renderFailingRoute(false, 'en');

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).toHaveTextContent('Something went wrong');
  });

  it('brings its own main landmark when it replaces the whole page', () => {
    renderFailingRoute(true);

    const main = screen.getByRole('main');

    expect(main).toHaveAttribute('id', 'main');
  });

  it('adds no main landmark when it renders inside a layout', () => {
    renderFailingRoute(false);

    const main = screen.queryByRole('main');

    expect(main).not.toBeInTheDocument();
  });

  it('sets the tab title to the error title', () => {
    renderFailingRoute(false);

    const title = document.title;

    expect(title).toBe('Algo salió mal — Pokbol');
  });
});
