import type { RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import type { Locale } from '../../../src/core/i18n/types';
import type { NavItem } from '../../../src/core/layout/nav-item';
import { renderWithProviders } from '../../helpers/render-with-providers';

/** Two sections labeled with the app's navigation keys (core has no section texts of its own). */
export const testNavItems: readonly NavItem[] = [
  { to: '/', labelKey: 'nav.home', icon: <svg />, end: true },
  { to: '/second', labelKey: 'nav.admin', icon: <svg /> },
];

/** Renders a layout as the parent route of `/` and `/second`, starting at `path`. */
export function renderLayout(layout: ReactElement, path: string, locale: Locale = 'es'): RenderResult {
  const router = createMemoryRouter(
    [
      {
        element: layout,
        children: [
          { index: true, element: <p>Home content</p> },
          { path: 'second', element: <p>Second content</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );

  return renderWithProviders(<RouterProvider router={router} />, { locale });
}
