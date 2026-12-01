import { createBrowserRouter, Outlet } from 'react-router';
import type { RouteObject } from 'react-router';

import { AdminLayout } from '../core/layout/AdminLayout';
import { MAIN_CONTENT_ID } from '../core/layout/main-content-id';
import { PublicLayout } from '../core/layout/PublicLayout';
import { NotFoundPage } from '../core/pages/NotFoundPage';
import { FocusOnNavigate } from '../core/routing/FocusOnNavigate';
import { AppErrorBoundary } from './AppErrorBoundary';
import { adminNavItems, publicNavItems } from './nav-items';
import { AdminHomePage } from './pages/AdminHomePage';
import { HomePage } from './pages/HomePage';

/** Root of every route: things that apply to all pages, around the matched layout. */
function RootRoute() {
  return (
    <>
      <FocusOnNavigate targetId={MAIN_CONTENT_ID} />
      <Outlet />
    </>
  );
}

/**
 * Route tree of the app. Exported so tests build a memory router from the same routes.
 *
 * Error boundaries come in two levels: one pathless route inside each layout catches a failing
 * page and keeps the header and navigation; the root one catches a failing layout and replaces the
 * whole page.
 */
export const routes: RouteObject[] = [
  {
    element: <RootRoute />,
    errorElement: <AppErrorBoundary standalone />,
    children: [
      {
        path: '/',
        element: <PublicLayout brandKey="app.name" items={publicNavItems} />,
        children: [
          {
            errorElement: <AppErrorBoundary />,
            children: [
              { index: true, element: <HomePage /> },
              { path: '*', element: <NotFoundPage appNameKey="app.name" /> },
            ],
          },
        ],
      },
      {
        path: '/admin',
        // TODO(H6): guard the administration routes with the session (redirect to sign in).
        element: <AdminLayout brandKey="app.name" homePath="/admin" items={adminNavItems} />,
        children: [
          {
            errorElement: <AppErrorBoundary />,
            children: [
              { index: true, element: <AdminHomePage /> },
              {
                path: '*',
                element: <NotFoundPage appNameKey="app.name" homePath="/admin" homeLabelKey="admin.notFound.home" />,
              },
            ],
          },
        ],
      },
    ],
  },
];

/**
 * The browser router, created once at module level. Creating it inside a component (even in
 * `useState`) would build a second router under StrictMode's double render.
 */
export const router = createBrowserRouter(routes);
