/*
 * Shapes and constants of the session endpoints: sign in with email and password, refresh the
 * access token with the httpOnly refresh cookie, and sign out.
 */

/**
 * Routes of the auth endpoints, relative to the API prefix (`/api`). The refresh cookie is scoped to
 * these paths, so the web and the API must agree on them.
 */
export const AUTH_PATHS = {
  LOGIN: '/auth/login',
  REFRESH: '/auth/refresh',
  LOGOUT: '/auth/logout',
  PASSWORD_RESET: '/auth/password-reset',
} as const;

export type AuthPath = (typeof AUTH_PATHS)[keyof typeof AUTH_PATHS];

/**
 * Header that refresh and logout require. A cross-site form cannot set a custom header, so its
 * presence proves the request came from our own script (CSRF defense for the cookie endpoints).
 * Lowercase because Node exposes incoming header names in lowercase.
 */
export const CSRF_HEADER_NAME = 'x-requested-with';

/** Only accepted value of `CSRF_HEADER_NAME`. */
export const CSRF_HEADER_VALUE = 'fetch';

/** Body of `POST /api/auth/login`. The email is compared case-insensitively after trimming. */
export interface LoginRequest {
  readonly email: string;
  readonly password: string;
}

/**
 * Body of a successful login or refresh. The refresh token never appears here: it travels only in
 * the httpOnly cookie, so scripts cannot read it.
 */
export interface AccessTokenResponse {
  /** Short-lived JWT, sent back as `Authorization: Bearer <accessToken>`. */
  readonly accessToken: string;
  /** Seconds until `accessToken` expires, counted from the response. */
  readonly expiresIn: number;
}
