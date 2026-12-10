import type {
  AccessTokenResponse,
  ChangePasswordRequest,
  LoginRequest,
  MeResponse,
  PasswordResetRequest,
} from '@baseball-tournaments/contracts/core';

import type { AuthApi } from '../auth/auth-api';
import { ApiError } from '../http/api-error';
import { WEB_ERROR_CODES } from '../http/error-codes';
import { isTransientRefreshFailure } from '../http/http-client';
import { type AccessTokenStore, accessTokenStore } from './access-token-store';
import { createPendingLogoutFlag, type PendingLogoutFlag } from './pending-logout';
import { createSessionChannel, type SessionChannel, type SessionEvent } from './session-channel';
import type { RefreshSessionOptions } from './session-config';
import { readTokenSubject } from './token-subject';

/** Why there is no session: none was found, the user signed out (here or in another tab), or it expired. */
export type AnonymousReason = 'noSession' | 'signedOut' | 'expired';

/**
 * What the app knows about the session.
 * - `unknown`: restoring it (boot or after another tab signed in). Nothing is decided yet.
 * - `unavailable`: the API could not be reached while restoring it (no response, `429`, `5xx`). The
 *   refresh cookie may still be valid, so the user is not sent to sign in; `restore` tries again.
 * - `anonymous`: there is no session. After a sign out the API did not confirm, `signOutError` holds
 *   a `LOGOUT_UNCONFIRMED` error so the UI can say so.
 * - `authenticated`: signed in, with the account as `GET /api/me` returned it.
 */
export type SessionState =
  | { readonly status: 'unknown' }
  | { readonly status: 'unavailable'; readonly error: unknown }
  | { readonly status: 'anonymous'; readonly reason: AnonymousReason; readonly signOutError?: ApiError }
  | { readonly status: 'authenticated'; readonly me: MeResponse };

export interface SessionController {
  readonly getState: () => SessionState;
  /** Calls `listener` after every state change. Returns the function that stops it. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Opens the cross-tab channel and restores the session the first time. Safe to call again. */
  readonly start: () => void;
  /** Closes the cross-tab channel. A later `start` opens it again without restoring again. */
  readonly stop: () => void;
  /**
   * Restores the session from the refresh cookie (silent refresh, then `GET /api/me`). When a sign out
   * of this tab is still unconfirmed, it retries the logout instead and stays anonymous.
   */
  readonly restore: () => Promise<void>;
  /**
   * Signs in, starts a new token generation and loads the account. Rejects with the `ApiError` of the
   * login or of `GET /api/me`; then the state is not authenticated.
   */
  readonly signIn: (credentials: LoginRequest) => Promise<void>;
  /**
   * Always ends the session here first: clears the token, turns anonymous (`signedOut`) and tells the
   * other tabs, so the user is never trapped signed in. Then revokes it in the API (best effort): if
   * that fails, it remembers a pending logout for the next boot and sets `signOutError`
   * (`LOGOUT_UNCONFIRMED`). It never rejects.
   */
  readonly signOut: () => Promise<void>;
  /**
   * Changes the password of the signed-in account. The API revokes every session of the account and
   * returns a new access token (with a new refresh cookie) for this one. It is the same account, so
   * the token renews the session (`set`, same generation) instead of starting a new identity; then the
   * account is loaded again, which clears `mustChangePassword`, and the other tabs are told the cookie
   * changed (`signedIn`), so they restore from it. Rejects with the `ApiError` of the change, and then
   * nothing changes. If the session ended or changed while the request was in flight, the token is
   * dropped.
   *
   * The request runs inside `runExclusive` (the refresh lock), so no refresh of any tab can answer
   * after it with the revoked cookie. It does not refresh inside the lock: on a `401` it releases the
   * lock, renews the token by loading the account through the HTTP client, and tries once more.
   */
  readonly changePassword: (body: ChangePasswordRequest) => Promise<void>;
  /**
   * Sets a password with a one-use setup link token. Rejects with the `ApiError` of the API. On success
   * the API has revoked every session of that account; if this tab has a session (of that account or
   * another one), it is ended like a sign out, so the user signs in again with the new password.
   */
  readonly resetPassword: (body: PasswordResetRequest) => Promise<void>;
  /** Hook for the HTTP client: the session could not be renewed. */
  readonly handleExpired: () => void;
  /**
   * Tells whether a token from a refresh of the HTTP client belongs to the signed-in account (compares
   * its `sub` with `me.id`). An unreadable token is not the same account. After another tab signed in
   * and until this tab knows the account again (authenticated or anonymous), no token is accepted:
   * there is no identity to compare with. Otherwise, with no account loaded (boot, signed out), `true`.
   * The controller's own restore does not use it (it passes `acceptIdentityChange`).
   */
  readonly isCurrentIdentity: (accessToken: string) => boolean;
}

export interface SessionControllerOptions {
  readonly authApi: Pick<AuthApi, 'login' | 'logout' | 'resetPassword'>;
  /**
   * Calls `PUT /api/me/password` through the client with the session, without refreshing on a `401`
   * (see `changePassword` in `account-api.ts`).
   */
  readonly changePassword: (body: ChangePasswordRequest) => Promise<AccessTokenResponse>;
  /**
   * Runs a task holding the session refresh lock (`SessionConfig.runExclusive`). Defaults to running
   * it at once, without a lock.
   */
  readonly runExclusive?: <T>(task: () => Promise<T>) => Promise<T>;
  /**
   * The lock-wrapped refresh of `createSessionConfig`, so a boot never races another tab's refresh.
   * The restore calls it with `acceptIdentityChange`, because it decides the account itself.
   */
  readonly refreshSession: (options?: RefreshSessionOptions) => Promise<string | null>;
  /** Loads `GET /api/me` through the client with the session (see `fetchMe`). */
  readonly loadMe: () => Promise<MeResponse>;
  /** Defaults to the app's in-memory store. */
  readonly tokenStore?: AccessTokenStore;
  /** Opens the cross-tab channel; `undefined` when there is none. Defaults to `createSessionChannel`. */
  readonly openChannel?: () => SessionChannel | undefined;
  /** Remembers an unconfirmed logout across reloads and tabs. Defaults to a `localStorage` flag. */
  readonly pendingLogout?: PendingLogoutFlag;
}

const UNKNOWN: SessionState = { status: 'unknown' };

/** A failure that says nothing about the session: keep trying instead of signing the user out. */
function isUnavailable(error: unknown): boolean {
  if (isTransientRefreshFailure(error)) {
    return true;
  }
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const { name } = error as { name?: unknown };
  return name === 'AbortError' || name === 'TimeoutError';
}

/**
 * Creates the session state of the app, outside React so the HTTP client's expiry hook can reach it
 * (React reads it with `useSyncExternalStore`, see `SessionProvider`).
 *
 * Every operation (restore, sign in, sign out, expiry, a message from another tab) takes a new
 * operation number; an async result is applied only while its number is still the latest, so a slow
 * restore never overwrites a sign in or a sign out that happened meanwhile.
 *
 * Across tabs: sign in and sign out are broadcast. A tab that hears `signedOut` forgets its token; a
 * tab that hears `signedIn` forgets its token and restores the session from the shared cookie, so it
 * never keeps acting as the previous account (while it shows the same account, the UI stays mounted).
 * Without `BroadcastChannel`, `isCurrentIdentity` catches the change on the next refresh.
 *
 * Every exit of a restore either starts the restored token (`start`) or clears the token (`clear`):
 * both change the token generation, so a refresh the HTTP client started meanwhile, for a request of
 * the account shown before, is dropped and that request is never replayed as another account.
 */
export function createSessionController({
  authApi,
  refreshSession,
  loadMe,
  changePassword,
  runExclusive = (task) => task(),
  tokenStore = accessTokenStore,
  openChannel = () => createSessionChannel(),
  pendingLogout = createPendingLogoutFlag(),
}: SessionControllerOptions): SessionController {
  let state: SessionState = UNKNOWN;
  let operation = 0;
  let restored = false;
  /**
   * `true` from a `signedIn` broadcast until this tab knows its account again (authenticated or
   * anonymous). Meanwhile `isCurrentIdentity` accepts no token from the HTTP client's refreshes.
   */
  let identityChangePending = false;
  /**
   * Changes on every successful sign in, here or in another tab (`signedIn`). A sign out compares it
   * after its logout fails: if the user signed in again meanwhile, the failed logout belongs to the
   * old session and must not leave a pending logout that would revoke the new one on the next boot.
   * Not the operation number, which also changes on expiry or on a sign out in another tab.
   */
  let signInGeneration = 0;
  let channel: SessionChannel | undefined;
  let unsubscribeChannel: (() => void) | undefined;
  const listeners = new Set<() => void>();

  function setState(next: SessionState): void {
    if (next.status === 'authenticated' || next.status === 'anonymous') {
      identityChangePending = false;
    }
    state = next;
    for (const listener of listeners) {
      listener();
    }
  }

  function becomeAnonymous(reason: AnonymousReason): void {
    operation++;
    tokenStore.clear();
    setState({ status: 'anonymous', reason });
  }

  /** Loads the account of the token just stored; applies the result only if `current` is still the latest. */
  async function loadAccount(current: number): Promise<void> {
    try {
      const me = await loadMe();
      if (current === operation) {
        setState({ status: 'authenticated', me });
      }
    } catch (error: unknown) {
      if (current !== operation) {
        return;
      }
      if (isUnavailable(error)) {
        setState({ status: 'unavailable', error });
        return;
      }
      tokenStore.clear();
      setState({ status: 'anonymous', reason: 'noSession' });
    }
  }

  /**
   * Retries the logout the API did not confirm. The tab stays anonymous either way and never restores
   * the session from the cookie while the logout is unconfirmed.
   */
  async function confirmPendingLogout(current: number): Promise<void> {
    tokenStore.clear();
    try {
      await authApi.logout();
      pendingLogout.clear();
    } catch {
      // Still unconfirmed: the flag stays for the next boot.
    }
    if (current === operation) {
      setState({ status: 'anonymous', reason: 'signedOut' });
    }
  }

  /**
   * Restores the session from the cookie. With `keepAccountId` (another tab signed in while this one
   * shows that account), the `authenticated` state is kept while the refresh runs, so the protected UI
   * is not unmounted; it only changes if the refreshed token belongs to another account or fails.
   */
  async function restoreSession(keepAccountId?: string): Promise<void> {
    restored = true;
    const current = ++operation;
    if (pendingLogout.isSet()) {
      setState(UNKNOWN);
      await confirmPendingLogout(current);
      return;
    }
    if (keepAccountId === undefined) {
      setState(UNKNOWN);
    }
    let token: string | null;
    try {
      // The restore decides the account itself (same, another, none), so the refresh accepts any.
      token = await refreshSession({ acceptIdentityChange: true });
    } catch (error: unknown) {
      if (current === operation) {
        // No token restored: the generation still changes, so a refresh the HTTP client started in
        // this window (for a request of the account shown before) is dropped.
        tokenStore.clear();
        setState(
          isUnavailable(error) ? { status: 'unavailable', error } : { status: 'anonymous', reason: 'noSession' },
        );
      }
      return;
    }
    if (current !== operation) {
      // A newer operation (sign in, sign out, expiry, another restore) owns the token now.
      return;
    }
    if (token === null) {
      tokenStore.clear();
      setState({ status: 'anonymous', reason: 'noSession' });
      return;
    }
    if (keepAccountId !== undefined && readTokenSubject(token) !== keepAccountId) {
      // Another account: what this tab shows is stale, so it stops showing it while loading the new one.
      setState(UNKNOWN);
    }
    // A restored session may belong to another account than the tab knew: always a new generation.
    tokenStore.start(token);
    await loadAccount(current);
  }

  async function signOut(): Promise<void> {
    becomeAnonymous('signedOut');
    channel?.post('signedOut');
    const current = operation;
    const signedInAs = signInGeneration;
    try {
      await authApi.logout();
      pendingLogout.clear();
    } catch {
      if (signedInAs !== signInGeneration) {
        // The user signed in again meanwhile: the new session replaced the cookie, so this failure
        // is about the old one and must not revoke the new session on the next boot.
        return;
      }
      // Any failure (no response, 403, 5xx, timeout): the cookie may still be valid. The next boot
      // of this tab retries the logout before it would restore anything.
      pendingLogout.set();
      if (current === operation) {
        const signOutError = new ApiError({ status: 0, code: WEB_ERROR_CODES.LOGOUT_UNCONFIRMED });
        setState({ status: 'anonymous', reason: 'signedOut', signOutError });
      }
    }
  }

  /**
   * Sends the password change holding the refresh lock. A `401` means the access token expired and
   * nothing was changed: outside the lock, `loadMe` renews it through the HTTP client (or ends the
   * session), then the change is tried once more. A second `401` is thrown.
   */
  async function requestPasswordChange(body: ChangePasswordRequest): Promise<AccessTokenResponse> {
    try {
      return await runExclusive(() => changePassword(body));
    } catch (error: unknown) {
      if (!(error instanceof ApiError) || error.status !== 401) {
        throw error;
      }
    }
    await loadMe();
    return runExclusive(() => changePassword(body));
  }

  function restore(): Promise<void> {
    return restoreSession();
  }

  function handleChannelEvent(event: SessionEvent): void {
    if (event === 'signedOut') {
      becomeAnonymous('signedOut');
      return;
    }
    // A deliberate sign in replaced the cookie: an unconfirmed logout of this tab no longer applies.
    signInGeneration++;
    pendingLogout.clear();
    // The cookie now belongs to whoever signed in there: drop this tab's token before anything uses it.
    identityChangePending = true;
    tokenStore.clear();
    void restoreSession(state.status === 'authenticated' ? state.me.id : undefined);
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: () => {
      if (channel === undefined) {
        channel = openChannel();
        unsubscribeChannel = channel?.subscribe(handleChannelEvent);
      }
      if (!restored) {
        void restore();
      }
    },
    stop: () => {
      unsubscribeChannel?.();
      channel?.close();
      unsubscribeChannel = undefined;
      channel = undefined;
    },
    restore,
    signIn: async (credentials) => {
      const current = ++operation;
      const response = await authApi.login(credentials);
      // The shared cookie belongs to this account from now on, whatever happens next here.
      signInGeneration++;
      pendingLogout.clear();
      channel?.post('signedIn');
      if (current !== operation) {
        return;
      }
      // A new identity: a request sent before this sign in is never retried with this token.
      tokenStore.start(response.accessToken);
      let me: MeResponse;
      try {
        me = await loadMe();
      } catch (error: unknown) {
        // The state stays anonymous; the sign in page shows the error. The cookie may still restore
        // the session on the next boot.
        if (current === operation) {
          tokenStore.clear();
        }
        throw error;
      }
      if (current === operation) {
        setState({ status: 'authenticated', me });
      }
    },
    signOut,
    changePassword: async (body) => {
      if (state.status !== 'authenticated') {
        throw new ApiError({ status: 401, code: WEB_ERROR_CODES.UNAUTHENTICATED });
      }
      const accountId = state.me.id;
      const started = operation;
      const response = await requestPasswordChange(body);
      // Sign out, expiry or another tab's sign in while the request was in flight: this tab no longer
      // holds that session, so the token is not stored. A token of another account is never stored
      // either; the next request then renews the session from the new cookie, with its identity check.
      if (started !== operation || readTokenSubject(response.accessToken) !== accountId) {
        return;
      }
      const current = ++operation;
      // The API replaced the cookie with a new session, like a sign in: a logout left unconfirmed
      // (possibly by another tab, the flag is shared) belongs to the old one and must not revoke it.
      signInGeneration++;
      pendingLogout.clear();
      // Same account (the API only bumped its token version): a renewal, so a request of this session
      // that failed meanwhile may still be retried with it, and a refresh that loses the race with the
      // revoked cookie does not end the session (see `createHttpClient`).
      tokenStore.set(response.accessToken);
      // The shared refresh cookie was replaced and every other session revoked: other tabs restore.
      channel?.post('signedIn');
      await loadAccount(current);
    },
    resetPassword: async (body) => {
      await authApi.resetPassword(body);
      // Whichever account this tab shows, end it here so the sign in page does not send the user
      // back: the reset account must sign in with its new password (its sessions are already revoked).
      if (state.status !== 'anonymous') {
        void signOut();
      }
    },
    handleExpired: () => {
      // The HTTP client already expired the token; only the state is left.
      operation++;
      setState({ status: 'anonymous', reason: 'expired' });
    },
    isCurrentIdentity: (accessToken) => {
      if (state.status === 'authenticated') {
        return readTokenSubject(accessToken) === state.me.id;
      }
      return !identityChangePending;
    },
  };
}
