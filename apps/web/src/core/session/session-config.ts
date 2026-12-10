import { AUTH_PATHS } from '@baseball-tournaments/contracts/core';

import type { AuthApi } from '../auth/auth-api';
import { type CrossTabLock, createCrossTabLock } from './cross-tab-lock';

/** Name of the Web Lock that serializes session refreshes across the tabs of the origin. */
export const REFRESH_LOCK_NAME = 'session-refresh';

export interface RefreshSessionOptions {
  /**
   * Skips the `isCurrentIdentity` check. Only for the session restore, which decides the account
   * itself; the refreshes of the HTTP client never pass it.
   */
  readonly acceptIdentityChange?: boolean;
}

/** How the app instance renews and ends the session. */
export interface SessionConfig {
  /**
   * Gets a new access token using the refresh cookie, or `null` when there is no valid session.
   * Rejects when the session state is unknown (for example `NETWORK_ERROR`), so a failed connection
   * does not end a session that may still be valid. A token of another account than the tab shows
   * counts as no session, unless `acceptIdentityChange` is set.
   */
  readonly refreshSession: (options?: RefreshSessionOptions) => Promise<string | null>;
  /**
   * Runs `task` holding the same cross-tab lock as `refreshSession`, so no refresh of any tab is in
   * flight meanwhile. For a request that replaces the refresh cookie (the password change): a refresh
   * that reached the API before it could otherwise answer after it and overwrite the new cookie with
   * the revoked one. The lock is not reentrant: a request inside `task` must not trigger a refresh
   * (send it with `skipSessionRefresh`).
   */
  readonly runExclusive: <T>(task: () => Promise<T>) => Promise<T>;
  /** Called once when the session cannot be renewed; not again until a new token is set (login). */
  readonly onSessionExpired: () => void;
  /**
   * Tells whether a path is a session endpoint (login, refresh, logout, password reset). A `401`
   * from them is an answer, never a reason to refresh: from the refresh itself it would loop.
   */
  readonly isAuthRequest: (path: string) => boolean;
}

export interface SessionConfigOptions {
  /**
   * Hook the app injects to clear its user state and navigate when the session is lost. Called once
   * per expiry, however many requests fail at the same time.
   */
  readonly onExpired: () => void;
  readonly authApi: Pick<AuthApi, 'refresh'>;
  /** Defaults to the Web Lock `REFRESH_LOCK_NAME` (an in-tab queue where Web Locks are missing). */
  readonly lock?: CrossTabLock;
  /**
   * Tells whether a refreshed access token belongs to the account this tab shows. The refresh cookie
   * is shared by every tab, so another tab may have signed in with another account meanwhile. When
   * it returns `false` the refresh counts as no session (`null`): the session of this tab ends and a
   * request is never retried with another identity. Default: every token is accepted.
   */
  readonly isCurrentIdentity?: (accessToken: string) => boolean;
}

const AUTH_REQUEST_PATHS: readonly string[] = Object.values(AUTH_PATHS);

/**
 * Creates the session configuration of the app. Each refresh holds the cross-tab lock while it calls
 * the refresh endpoint, because the refresh token rotates and every tab shares the same cookie.
 * A token of another account than the tab shows ends the session (see `isCurrentIdentity`).
 */
export function createSessionConfig({
  onExpired,
  authApi,
  lock = createCrossTabLock(REFRESH_LOCK_NAME),
  isCurrentIdentity = () => true,
}: SessionConfigOptions): SessionConfig {
  return {
    refreshSession: (options) =>
      lock.run(async () => {
        const response = await authApi.refresh();
        if (response === null) {
          return null;
        }
        if (options?.acceptIdentityChange !== true && !isCurrentIdentity(response.accessToken)) {
          return null;
        }
        return response.accessToken;
      }),
    runExclusive: (task) => lock.run(task),
    onSessionExpired: onExpired,
    isAuthRequest: (path) => AUTH_REQUEST_PATHS.includes(path),
  };
}
