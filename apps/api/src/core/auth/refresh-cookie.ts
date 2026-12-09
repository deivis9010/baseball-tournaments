import { parseCookie } from 'cookie';
import { GLOBAL_PREFIX } from '../bootstrap/configure-app';
import type { AuthCookieConfig } from '../config/app-config.service';

/**
 * Name of the refresh cookie when it is `Secure`. The `__Secure-` prefix makes the browser refuse
 * it unless it is set over HTTPS with `Secure`, so a plain-HTTP page cannot plant or overwrite it.
 */
export const SECURE_REFRESH_COOKIE_NAME = '__Secure-refresh_token';
/** Name without `Secure` (only allowed outside production, see the config). */
export const PLAIN_REFRESH_COOKIE_NAME = 'refresh_token';
/**
 * The cookie only travels to the auth routes (`/api/auth/...`): the rest of the API never receives
 * it, so it never reaches their logs or handlers. No `Domain`: host-only.
 */
export const REFRESH_COOKIE_PATH = `/${GLOBAL_PREFIX}/auth`;

const MS_PER_SECOND = 1_000;

/** Attributes of the refresh cookie, in the shape of Express's `CookieOptions` (`maxAge` in ms). */
export interface RefreshCookieOptions {
  readonly httpOnly: true;
  readonly secure: boolean;
  readonly sameSite: 'lax';
  readonly path: string;
  readonly maxAge: number;
}

/** The part of an Express response that sets cookies (`res.cookie`). */
export interface CookieWriter {
  cookie(name: string, value: string, options: RefreshCookieOptions): unknown;
}

export function refreshCookieName(config: AuthCookieConfig): string {
  return config.secure ? SECURE_REFRESH_COOKIE_NAME : PLAIN_REFRESH_COOKIE_NAME;
}

/**
 * Attributes of the refresh cookie: HttpOnly (scripts cannot read it), Secure per config,
 * SameSite=Lax (not sent on cross-site POSTs), `Path=/api/auth`, no Domain. Express takes `maxAge` in
 * milliseconds and writes `Max-Age` in seconds (and a matching `Expires`).
 */
export function refreshCookieOptions(config: AuthCookieConfig, maxAgeSeconds: number): RefreshCookieOptions {
  return {
    httpOnly: true,
    secure: config.secure,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    maxAge: Math.max(0, Math.floor(maxAgeSeconds)) * MS_PER_SECOND,
  };
}

/** Sets the refresh cookie with `token`, living `maxAgeSeconds` (until the token's `expiresAt`). */
export function setRefreshCookie(
  res: CookieWriter,
  config: AuthCookieConfig,
  token: string,
  maxAgeSeconds: number,
): void {
  res.cookie(refreshCookieName(config), token, refreshCookieOptions(config, maxAgeSeconds));
}

/**
 * Removes the refresh cookie: same name, path and attributes, empty value and `Max-Age=0`. Not
 * `res.clearCookie`, which in Express 5 drops `maxAge` and only sends an old `Expires`.
 */
export function clearRefreshCookie(res: CookieWriter, config: AuthCookieConfig): void {
  res.cookie(refreshCookieName(config), '', refreshCookieOptions(config, 0));
}

/**
 * The refresh token from a `Cookie` header, or `undefined` when the header or the cookie is missing
 * or empty. Only the configured name is read: with `Secure` on, a plain `refresh_token` is ignored.
 * The value is not checked here; the refresh token service rejects a malformed one.
 */
export function readRefreshCookie(cookieHeader: unknown, config: AuthCookieConfig): string | undefined {
  if (typeof cookieHeader !== 'string' || cookieHeader === '') return undefined;
  const value = parseCookie(cookieHeader)[refreshCookieName(config)];
  return value === undefined || value === '' ? undefined : value;
}
