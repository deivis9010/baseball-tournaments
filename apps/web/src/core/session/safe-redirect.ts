/** Longest path accepted as a redirect target; a longer value is not a path the app links to. */
const MAX_REDIRECT_LENGTH = 2048;

/** Whitespace, C0 controls, DEL and backslash: browsers strip or reinterpret them (`/\evil` is `//evil`). */
// eslint-disable-next-line no-control-regex -- control characters are exactly what this rejects.
const UNSAFE_CHARS = /[\\\s\x00-\x1f\x7f]/;

/** Placeholder origin to resolve a path and check that it stays on the same origin. */
const RESOLVE_ORIGIN = 'http://redirect.invalid';

/** What a decoded path must not hold: a backslash or a control character (an encoded space is fine). */
// eslint-disable-next-line no-control-regex -- control characters are exactly what this rejects.
const UNSAFE_DECODED_CHARS = /[\\\x00-\x1f\x7f]/;

function isSafePath(path: string, unsafeChars: RegExp): boolean {
  return path.startsWith('/') && !path.startsWith('//') && !unsafeChars.test(path);
}

/**
 * Returns `value` when it is an internal path of the app (for example `next` after signing in), or
 * `fallback` otherwise, so a crafted link can never send the user to another site (open redirect,
 * OWASP A01). Accepted: starts with a single `/`, no backslash, whitespace or control characters;
 * after one more percent-decoding still a single `/` and no backslash or control characters
 * (`/%2F%2Fevil`, `/%5Cevil`); and it resolves to the same origin. Schemes
 * (`https:`, `javascript:`) fail the first check because they do not start with `/`.
 */
export function safeRedirectPath(value: string | null | undefined, fallback: string): string {
  if (typeof value !== 'string' || value.length > MAX_REDIRECT_LENGTH || !isSafePath(value, UNSAFE_CHARS)) {
    return fallback;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return fallback;
  }
  if (!isSafePath(decoded, UNSAFE_DECODED_CHARS)) {
    return fallback;
  }
  try {
    if (new URL(value, RESOLVE_ORIGIN).origin !== RESOLVE_ORIGIN) {
      return fallback;
    }
  } catch {
    return fallback;
  }
  return value;
}
