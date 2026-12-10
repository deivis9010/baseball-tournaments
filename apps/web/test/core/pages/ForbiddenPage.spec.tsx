import { screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';

import { ForbiddenPage } from '../../../src/core/pages/ForbiddenPage';
import { renderWithProviders } from '../../helpers/render-with-providers';

function renderForbidden(element: ReactElement, locale: 'es' | 'en' = 'es') {
  const router = createMemoryRouter([{ path: '/', element }]);
  renderWithProviders(<RouterProvider router={router} />, { locale });
}

describe('ForbiddenPage', () => {
  afterEach(() => {
    document.title = '';
  });

  it('says plainly that the account has no access and offers the home page', () => {
    renderForbidden(<ForbiddenPage appNameKey="app.name" />);

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).toHaveTextContent('Sin acceso');
    expect(screen.getByRole('link', { name: 'Ir al inicio' })).toHaveAttribute('href', '/');
  });

  it('links to the given home path and sets the tab title in english', () => {
    renderForbidden(<ForbiddenPage appNameKey="app.name" homePath="/other" />, 'en');

    const link = screen.getByRole('link', { name: 'Go to the home page' });

    expect(link).toHaveAttribute('href', '/other');
    expect(document.title).toBe('Access denied — Pokbol');
  });
});
