import type { MeResponse } from '@baseball-tournaments/contracts/core';
import type { ReactNode } from 'react';
import Container from 'react-bootstrap/Container';
import { Navigate, Outlet, useLocation } from 'react-router';

import { useTranslation } from '../i18n/use-translation';
import { ErrorAlert } from '../ui/ErrorAlert';
import { LoadingStatus } from '../ui/LoadingStatus';
import { useSession } from './use-session';
import { ActionButton } from '../ui/ActionButton';

/** Query parameters the sign in page reads. */
export const SIGN_IN_PARAMS = {
  /** Internal path to go back to after signing in (checked with `safeRedirectPath`). */
  NEXT: 'next',
  /** Present (`1`) when the session expired, so the page says why the user is there. */
  EXPIRED: 'expired',
  /** Present (`1`) after a password was set with a setup link, so the page says it worked. */
  PASSWORD_RESET: 'passwordReset',
} as const;

/** Builds the sign in address that comes back to `next`, marking an expired session. */
export function buildSignInPath(signInPath: string, next: string, expired: boolean): string {
  const params = new URLSearchParams({ [SIGN_IN_PARAMS.NEXT]: next });
  if (expired) {
    params.set(SIGN_IN_PARAMS.EXPIRED, '1');
  }
  return `${signInPath}?${params.toString()}`;
}

export interface RequireSessionProps {
  /** Path of the sign in page. */
  signInPath: string;
  /**
   * Path of the password change page. When set, an account with `mustChangePassword` is sent there.
   * Leave it out on that page's own route, or it would redirect to itself.
   */
  passwordChangePath?: string;
  /** Who may see the content. Default: any signed-in account. The API still checks every request. */
  allow?: (me: MeResponse) => boolean;
  /** Shown when `allow` returns `false` (the app passes its 403 page). */
  forbidden: ReactNode;
  /** Protected content. Default: the child routes (`Outlet`). */
  children?: ReactNode;
}

/**
 * Route guard. Restoring → an announced loading status; API unreachable → the error and a retry
 * button (the session may still be valid); no session → sign in, with the current address as `next`;
 * password change pending → that page; not allowed → `forbidden`. It only decides what the web shows:
 * authorization is enforced by the API (OWASP A01).
 */
export function RequireSession({ signInPath, passwordChangePath, allow, forbidden, children }: RequireSessionProps) {
  const { t } = useTranslation();
  const { state, restore } = useSession();
  const location = useLocation();

  switch (state.status) {
    case 'unknown':
      return (
        <Container>
          <LoadingStatus label={t('session.loading')} />
        </Container>
      );
    case 'unavailable':
      return (
        <Container>
          <ErrorAlert error={state.error} />
          <ActionButton icon="refresh" variant="primary" onClick={() => void restore()}>
            {t('session.retry')}
          </ActionButton>
        </Container>
      );
    case 'anonymous': {
      const next = `${location.pathname}${location.search}`;
      return <Navigate to={buildSignInPath(signInPath, next, state.reason === 'expired')} replace />;
    }
    case 'authenticated':
      if (passwordChangePath !== undefined && state.me.mustChangePassword) {
        return <Navigate to={passwordChangePath} replace />;
      }
      if (allow !== undefined && !allow(state.me)) {
        return forbidden;
      }
      return children ?? <Outlet />;
  }
}
