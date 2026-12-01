/** How the app instance renews and ends the session. */
export interface SessionConfig {
  /** Gets a new access token using the refresh cookie, or `null` when there is no valid session. */
  readonly refreshSession: () => Promise<string | null>;
  /** Called once when the session cannot be renewed; not again until a new token is set (login). */
  readonly onSessionExpired: () => void;
  /** Tells whether a path is the refresh request itself, which must never trigger a refresh. */
  readonly isRefreshRequest: (path: string) => boolean;
}

export const sessionConfig: SessionConfig = {
  // TODO(H6): call the real refresh endpoint (httpOnly cookie, rotation).
  refreshSession: () => Promise.resolve(null),
  // TODO(H6): clear user state and redirect to login (A1). Login must call `accessTokenStore.set`,
  // which leaves the expired state so `401`s refresh again.
  onSessionExpired: () => undefined,
  // TODO(H6): match the refresh endpoint path once the API has it.
  isRefreshRequest: () => false,
};
