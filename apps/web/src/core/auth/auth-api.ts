import {
  type AccessTokenResponse,
  AUTH_PATHS,
  type LoginRequest,
  type PasswordResetRequest,
} from '@baseball-tournaments/contracts/core';

import { ApiError } from '../http/api-error';
import { WEB_ERROR_CODES } from '../http/error-codes';
import { createHttpClient } from '../http/http-client';

/** Calls of the session endpoints, which work with the refresh cookie instead of the access token. */
export interface AuthApi {
  /** Signs in. The API sets the refresh cookie; the caller stores the returned access token. */
  login(body: LoginRequest): Promise<AccessTokenResponse>;
  /**
   * Rotates the refresh cookie and returns a new access token, or `null` when there is no valid
   * session (`401`) or the body is not an `AccessTokenResponse`. Any other failure rejects with its
   * `ApiError` (for example `NETWORK_ERROR`, also after `REFRESH_TIMEOUT_MS` without an answer): the
   * session may still be valid, so the caller decides.
   */
  refresh(): Promise<AccessTokenResponse | null>;
  /**
   * Revokes the refresh token and clears the cookie. Rejects on any failure; no answer within
   * `LOGOUT_TIMEOUT_MS` rejects with `NETWORK_ERROR`, so a hung logout never blocks the sign out.
   */
  logout(): Promise<void>;
  /** Sets a password with a one-use setup link token. Starts no session. */
  resetPassword(body: PasswordResetRequest): Promise<void>;
}

/**
 * Longest wait for the refresh endpoint. The refresh runs while holding the cross-tab lock, so a
 * hung request would block the refresh of every tab; after this time it fails as `NETWORK_ERROR`.
 */
export const REFRESH_TIMEOUT_MS = 10_000;

/** Longest wait for the logout endpoint: after it, the logout counts as unconfirmed (`NETWORK_ERROR`). */
export const LOGOUT_TIMEOUT_MS = 10_000;

export interface AuthApiConfig {
  /** Validated base URL (see `core/config/env.ts`), for example `/api`. */
  readonly baseUrl: string;
  readonly fetchFn?: typeof fetch;
}

/** Narrows an untrusted body to an `AccessTokenResponse` with a non-empty token and a positive lifetime. */
export function isAccessTokenResponse(value: unknown): value is AccessTokenResponse {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { accessToken, expiresIn } = value as Record<string, unknown>;
  return (
    typeof accessToken === 'string' &&
    accessToken !== '' &&
    typeof expiresIn === 'number' &&
    Number.isFinite(expiresIn) &&
    expiresIn > 0
  );
}

/**
 * Creates the auth calls on a client without a session: they never send `Authorization` and a `401`
 * from them is an answer, never a reason to refresh (a refresh that refreshed itself would loop). The
 * client always sends the cookies and the CSRF header, which refresh and logout require.
 */
export function createAuthApi({ baseUrl, fetchFn }: AuthApiConfig): AuthApi {
  const client = createHttpClient({ baseUrl, fetchFn });

  /**
   * Posts to a session endpoint and gives up after `timeoutMs`: no answer is like a dropped
   * connection (`NETWORK_ERROR`). A timer, not `AbortSignal.timeout`, so it is cleared once the
   * answer arrives.
   */
  async function postWithTimeout(path: string, timeoutMs: number): Promise<unknown> {
    const timeout = new AbortController();
    const timer = setTimeout(() => {
      timeout.abort(new DOMException('The request timed out.', 'TimeoutError'));
    }, timeoutMs);
    try {
      return await client.post(path, { signal: timeout.signal });
    } catch (error: unknown) {
      if (timeout.signal.aborted) {
        throw new ApiError({ status: 0, code: WEB_ERROR_CODES.NETWORK_ERROR });
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    login: async (body) => {
      const response = await client.post(AUTH_PATHS.LOGIN, { body });
      if (!isAccessTokenResponse(response)) {
        throw new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
      }
      return response;
    },
    refresh: async () => {
      let response: unknown;
      try {
        // No answer in time says nothing about the session: it rejects with `NETWORK_ERROR`.
        response = await postWithTimeout(AUTH_PATHS.REFRESH, REFRESH_TIMEOUT_MS);
      } catch (error: unknown) {
        if (error instanceof ApiError && error.status === 401) {
          return null;
        }
        throw error;
      }
      // A 2xx that is not a token (for example a proxy page) cannot start a session: fail closed.
      return isAccessTokenResponse(response) ? response : null;
    },
    logout: async () => {
      await postWithTimeout(AUTH_PATHS.LOGOUT, LOGOUT_TIMEOUT_MS);
    },
    resetPassword: async (body) => {
      await client.post(AUTH_PATHS.PASSWORD_RESET, { body });
    },
  };
}
