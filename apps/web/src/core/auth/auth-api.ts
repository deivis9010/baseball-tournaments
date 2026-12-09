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
  /** Revokes the refresh token and clears the cookie. */
  logout(): Promise<void>;
  /** Sets a password with a one-use setup link token. Starts no session. */
  resetPassword(body: PasswordResetRequest): Promise<void>;
}

/**
 * Longest wait for the refresh endpoint. The refresh runs while holding the cross-tab lock, so a
 * hung request would block the refresh of every tab; after this time it fails as `NETWORK_ERROR`.
 */
export const REFRESH_TIMEOUT_MS = 10_000;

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

  return {
    login: async (body) => {
      const response = await client.post(AUTH_PATHS.LOGIN, { body });
      if (!isAccessTokenResponse(response)) {
        throw new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
      }
      return response;
    },
    refresh: async () => {
      // A timer, not `AbortSignal.timeout`, so it can be cleared once the answer arrives.
      const timeout = new AbortController();
      const timer = setTimeout(() => {
        timeout.abort(new DOMException('The refresh timed out.', 'TimeoutError'));
      }, REFRESH_TIMEOUT_MS);
      let response: unknown;
      try {
        response = await client.post(AUTH_PATHS.REFRESH, { signal: timeout.signal });
      } catch (error: unknown) {
        if (error instanceof ApiError && error.status === 401) {
          return null;
        }
        if (timeout.signal.aborted) {
          // No answer: like a dropped connection, it says nothing about the session.
          throw new ApiError({ status: 0, code: WEB_ERROR_CODES.NETWORK_ERROR });
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
      // A 2xx that is not a token (for example a proxy page) cannot start a session: fail closed.
      return isAccessTokenResponse(response) ? response : null;
    },
    logout: async () => {
      await client.post(AUTH_PATHS.LOGOUT);
    },
    resetPassword: async (body) => {
      await client.post(AUTH_PATHS.PASSWORD_RESET, { body });
    },
  };
}
