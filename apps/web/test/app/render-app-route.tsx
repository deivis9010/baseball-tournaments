import type { RenderResult } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { routes } from '../../src/app/router';
import type { Locale } from '../../src/core/i18n/types';
import { renderWithProviders } from '../helpers/render-with-providers';

/** Renders the app routes in a memory router starting at `path`, so tests do not share the browser router. */
export function renderAppRoute(path: string, locale: Locale = 'es'): RenderResult {
  const router = createMemoryRouter(routes, { initialEntries: [path] });

  return renderWithProviders(<RouterProvider router={router} />, { locale });
}
