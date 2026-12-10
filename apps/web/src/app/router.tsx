import { createBrowserRouter, Outlet } from 'react-router';
import type { RouteObject } from 'react-router';

import { ChangePasswordPage } from '../core/auth/pages/ChangePasswordPage';
import { MyAccountPage } from '../core/auth/pages/MyAccountPage';
import { ResetPasswordPage } from '../core/auth/pages/ResetPasswordPage';
import { SignInPage } from '../core/auth/pages/SignInPage';
import { AdminLayout } from '../core/layout/AdminLayout';
import { MAIN_CONTENT_ID } from '../core/layout/main-content-id';
import { PublicLayout } from '../core/layout/PublicLayout';
import { ForbiddenPage } from '../core/pages/ForbiddenPage';
import { NotFoundPage } from '../core/pages/NotFoundPage';
import { FocusOnNavigate } from '../core/routing/FocusOnNavigate';
import { RequireSession } from '../core/session/RequireSession';
import { canUseAdministration } from './access';
import { AppErrorBoundary } from './AppErrorBoundary';
import { adminNavItems, publicNavItems } from './nav-items';
import { AdminHomePage } from './pages/AdminHomePage';
import { HomePage } from './pages/HomePage';
import { leagueRoleLabel } from './role-labels';

/** Paths the session flow moves between. */
export const APP_PATHS = {
  SIGN_IN: '/sign-in',
  ADMIN_HOME: '/admin',
  ACCOUNT: '/account',
  PASSWORD_CHANGE: '/account/password',
  /** Public: the setup links built for the accounts point here (`/reset-password#token=...`). */
  RESET_PASSWORD: '/reset-password',
} as const;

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
 * whole page. The administration routes sit inside `RequireSession`, under the page error boundary.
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
              {
                path: APP_PATHS.SIGN_IN,
                element: <SignInPage appNameKey="app.name" defaultRedirect={APP_PATHS.ADMIN_HOME} />,
              },
              {
                // Public: whoever opens a setup link has no session yet (or has another one).
                path: APP_PATHS.RESET_PASSWORD,
                element: <ResetPasswordPage appNameKey="app.name" signInPath={APP_PATHS.SIGN_IN} />,
              },
              {
                // Any signed-in account, also without memberships; a pending password change goes first.
                path: APP_PATHS.ACCOUNT,
                element: (
                  <RequireSession
                    signInPath={APP_PATHS.SIGN_IN}
                    passwordChangePath={APP_PATHS.PASSWORD_CHANGE}
                    forbidden={<ForbiddenPage appNameKey="app.name" />}
                  >
                    <MyAccountPage
                      appNameKey="app.name"
                      changePasswordPath={APP_PATHS.PASSWORD_CHANGE}
                      roleLabel={leagueRoleLabel}
                    />
                  </RequireSession>
                ),
              },
              {
                // No `passwordChangePath` here: the page is the target of that redirect.
                path: APP_PATHS.PASSWORD_CHANGE,
                element: (
                  <RequireSession signInPath={APP_PATHS.SIGN_IN} forbidden={<ForbiddenPage appNameKey="app.name" />}>
                    <ChangePasswordPage appNameKey="app.name" donePath={APP_PATHS.ACCOUNT} />
                  </RequireSession>
                ),
              },
              { path: '*', element: <NotFoundPage appNameKey="app.name" /> },
            ],
          },
        ],
      },
      {
        path: APP_PATHS.ADMIN_HOME,
        element: <AdminLayout brandKey="app.name" homePath={APP_PATHS.ADMIN_HOME} items={adminNavItems} />,
        children: [
          {
            errorElement: <AppErrorBoundary />,
            children: [
              {
                // Every administration page, the admin 404 included, needs a session that may use it.
                element: (
                  <RequireSession
                    signInPath={APP_PATHS.SIGN_IN}
                    passwordChangePath={APP_PATHS.PASSWORD_CHANGE}
                    allow={canUseAdministration}
                    forbidden={<ForbiddenPage appNameKey="app.name" />}
                  />
                ),
                children: [
                  { index: true, element: <AdminHomePage /> },
                  {
                    path: '*',
                    element: (
                      <NotFoundPage
                        appNameKey="app.name"
                        homePath={APP_PATHS.ADMIN_HOME}
                        homeLabelKey="admin.notFound.home"
                      />
                    ),
                  },
                ],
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
