import { AUTH_PATHS } from '@baseball-tournaments/contracts/core';

import type { AuthApi } from '../auth/auth-api';
import { type CrossTabLock, createCrossTabLock } from './cross-tab-lock';

/** Name of the Web Lock that serializes session refreshes across the tabs of the origin. */
export const REFRESH_LOCK_NAME = 'session-refresh';

/** How the app instance renews and ends the session. */
export interface SessionConfig {
  /**
   * Gets a new access token using the refresh cookie, or `null` when there is no valid session.
   * Rejects when the session state is unknown (for example `NETWORK_ERROR`), so a failed connection
   * does not end a session that may still be valid.
   */
  readonly refreshSession: () => Promise<string | null>;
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
}

const AUTH_REQUEST_PATHS: readonly string[] = Object.values(AUTH_PATHS);

/**
 * Creates the session configuration of the app. Each refresh holds the cross-tab lock while it calls
 * the refresh endpoint, because the refresh token rotates and every tab shares the same cookie.
 */
export function createSessionConfig({
  onExpired,
  authApi,
  lock = createCrossTabLock(REFRESH_LOCK_NAME),
}: SessionConfigOptions): SessionConfig {
  return {
    refreshSession: () =>
      lock.run(async () => {
        const response = await authApi.refresh();
        return response?.accessToken ?? null;
      }),
    onSessionExpired: onExpired,
    isAuthRequest: (path) => AUTH_REQUEST_PATHS.includes(path),
  };
}
