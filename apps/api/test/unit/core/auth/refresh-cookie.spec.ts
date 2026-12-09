import { describe, expect, it } from '@jest/globals';
import {
  clearRefreshCookie,
  type CookieWriter,
  PLAIN_REFRESH_COOKIE_NAME,
  readRefreshCookie,
  REFRESH_COOKIE_PATH,
  type RefreshCookieOptions,
  refreshCookieName,
  refreshCookieOptions,
  SECURE_REFRESH_COOKIE_NAME,
  setRefreshCookie,
} from '../../../../src/core/auth/refresh-cookie';

const SECURE = { secure: true } as const;
const PLAIN = { secure: false } as const;
/** A fake refresh token value (43 base64url characters, like a real one). */
const FAKE_TOKEN = 'fake-refresh-token-aaaaaaaaaaaaaaaaaaaaaaaaa';

interface WrittenCookie {
  readonly name: string;
  readonly value: string;
  readonly options: RefreshCookieOptions;
}

function recordingWriter(): { writer: CookieWriter; written: WrittenCookie[] } {
  const written: WrittenCookie[] = [];
  return {
    written,
    writer: {
      cookie(name: string, value: string, options: RefreshCookieOptions): void {
        written.push({ name, value, options });
      },
    },
  };
}

describe('refresh cookie', () => {
  it('uses the __Secure- prefixed name when the cookie is Secure', () => {
    expect(refreshCookieName(SECURE)).toBe(SECURE_REFRESH_COOKIE_NAME);
  });

  it('uses the plain name when the cookie is not Secure', () => {
    expect(refreshCookieName(PLAIN)).toBe(PLAIN_REFRESH_COOKIE_NAME);
  });

  it('builds HttpOnly, SameSite=Lax attributes scoped to /api/auth with Max-Age in ms for Express', () => {
    const options = refreshCookieOptions(SECURE, 604_800);

    expect(options).toEqual({ httpOnly: true, secure: true, sameSite: 'lax', path: '/api/auth', maxAge: 604_800_000 });
    expect(REFRESH_COOKIE_PATH).toBe('/api/auth');
  });

  it('follows the config for the Secure attribute', () => {
    expect(refreshCookieOptions(PLAIN, 10).secure).toBe(false);
  });

  it('never builds a negative or fractional lifetime', () => {
    expect(refreshCookieOptions(SECURE, -5).maxAge).toBe(0);
    expect(refreshCookieOptions(SECURE, 1.9).maxAge).toBe(1_000);
  });

  it('sets the token with the cookie attributes', () => {
    const { writer, written } = recordingWriter();

    setRefreshCookie(writer, SECURE, FAKE_TOKEN, 60);

    expect(written).toEqual([
      { name: SECURE_REFRESH_COOKIE_NAME, value: FAKE_TOKEN, options: refreshCookieOptions(SECURE, 60) },
    ]);
  });

  it('clears the cookie with the same name and path, an empty value and Max-Age 0', () => {
    const { writer, written } = recordingWriter();

    clearRefreshCookie(writer, PLAIN);

    expect(written).toEqual([{ name: PLAIN_REFRESH_COOKIE_NAME, value: '', options: refreshCookieOptions(PLAIN, 0) }]);
  });

  it('reads the configured cookie from a Cookie header with other cookies', () => {
    const header = `other=1; ${SECURE_REFRESH_COOKIE_NAME}=${FAKE_TOKEN}; theme=dark`;

    expect(readRefreshCookie(header, SECURE)).toBe(FAKE_TOKEN);
  });

  it('ignores the plain cookie name when the cookie must be Secure', () => {
    expect(readRefreshCookie(`${PLAIN_REFRESH_COOKIE_NAME}=${FAKE_TOKEN}`, SECURE)).toBeUndefined();
  });

  it('returns nothing for a missing header, a missing cookie or an empty value', () => {
    expect(readRefreshCookie(undefined, SECURE)).toBeUndefined();
    expect(readRefreshCookie('', SECURE)).toBeUndefined();
    expect(readRefreshCookie('other=1', SECURE)).toBeUndefined();
    expect(readRefreshCookie(`${SECURE_REFRESH_COOKIE_NAME}=`, SECURE)).toBeUndefined();
  });
});
