import type { RenderResult } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { routes } from '../../src/app/router';
import type { Locale } from '../../src/core/i18n/types';
import type { SessionController } from '../../src/core/session/session-controller';
import { renderWithProviders } from '../helpers/render-with-providers';

export interface AppRouteRender extends RenderResult {
  /** The memory router, to read the current address (`router.state.location`). */
  router: ReturnType<typeof createMemoryRouter>;
}

/** Renders the app routes in a memory router starting at `path`, so tests do not share the browser router. */
export function renderAppRoute(path: string, locale: Locale = 'es', session?: SessionController): AppRouteRender {
  const router = createMemoryRouter(routes, { initialEntries: [path] });

  return { ...renderWithProviders(<RouterProvider router={router} />, { locale, session }), router };
}
