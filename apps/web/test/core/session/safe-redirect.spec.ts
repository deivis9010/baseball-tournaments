import { describe, expect, it } from 'vitest';

import { safeRedirectPath } from '../../../src/core/session/safe-redirect';

const FALLBACK = '/admin';

describe('safeRedirectPath', () => {
  it.each(['/admin', '/admin/teams?page=2', '/account/password', '/admin#games', '/a%20b'])(
    'keeps the internal path %s',
    (path) => {
      const result = safeRedirectPath(path, FALLBACK);

      expect(result).toBe(path);
    },
  );

  it.each([
    ['a protocol-relative URL', '//evil.example'],
    ['a backslash host', '/\\evil.example'],
    ['a backslash later in the path', '/admin\\..\\evil'],
    ['an absolute URL', 'https://evil.example'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a data URL', 'data:text/html,hi'],
    ['a relative path', 'admin'],
    ['an empty value', ''],
    ['an encoded protocol-relative URL', '/%2F%2Fevil.example'],
    ['an encoded backslash', '/%5Cevil.example'],
    ['a tab trick', '/\t/evil.example'],
    ['a newline trick', '/\n/evil.example'],
    ['a leading space', ' /admin'],
    ['an encoded control character', '/%00admin'],
    ['a malformed escape', '/%E0%A4%A'],
    ['a very long value', `/${'a'.repeat(3000)}`],
  ])('falls back for %s', (_label, value) => {
    const result = safeRedirectPath(value, FALLBACK);

    expect(result).toBe(FALLBACK);
  });

  it.each([null, undefined])('falls back when next is %s', (value) => {
    const result = safeRedirectPath(value, FALLBACK);

    expect(result).toBe(FALLBACK);
  });
});

describe('safeRedirectPath against open redirect bypasses', () => {
  const ORIGIN = 'http://app.invalid';

  const BYPASSES: readonly (readonly [string, string])[] = [
    ['two backslashes', '\\\\evil.example'],
    ['a slash and backslash', '/\\/evil.example'],
    ['an encoded second slash', '/%2Fevil.example'],
    ['a lowercase encoded backslash', '/%5cevil.example'],
    ['an encoded tab before the host', '/%09/evil.example'],
    ['a carriage return inside', '/\r/evil.example'],
    ['an encoded newline inside', '/%0A/evil.example'],
    ['a leading tab', '\t/admin'],
    ['a leading newline', '\n//evil.example'],
    ['a scheme with uppercase letters', 'JaVaScRiPt:alert(1)'],
    ['a data URL with base64', 'data:text/html;base64,PHNjcmlwdD4='],
    ['a scheme-relative URL with credentials', '//user@evil.example'],
    ['an absolute URL with a path that looks internal', 'https://evil.example/admin'],
    ['a protocol-relative URL with three slashes', '///evil.example'],
  ];

  it.each(BYPASSES)('falls back for %s', (_label, value) => {
    const result = safeRedirectPath(value, FALLBACK);

    expect(result).toBe(FALLBACK);
  });

  it.each([
    ['a dot segment before a double slash', '/.//evil.example'],
    ['a double-encoded protocol-relative URL', '/%252F%252Fevil.example'],
    ['a unicode division slash', '/\u2215evil.example'],
    ['a fullwidth slash', '/\uFF0Fevil.example'],
    ['a fullwidth backslash', '/\uFF3Cevil.example'],
    ['parent segments', '/../../evil.example'],
    ['a path made only of dots', '/..'],
  ])('keeps %s on the same origin when it accepts it', (_label, value) => {
    const result = safeRedirectPath(value, FALLBACK);

    const resolved = new URL(result, ORIGIN);
    expect(resolved.origin).toBe(ORIGIN);
    expect(resolved.host).toBe('app.invalid');
  });

  it('accepts no value that leaves the origin, from every listed trick', () => {
    const values = [...BYPASSES.map(([, value]) => value), '//evil.example', '/\\evil.example', 'https://evil.example'];

    const escaped = values
      .map((value) => safeRedirectPath(value, FALLBACK))
      .filter((result) => new URL(result, ORIGIN).origin !== ORIGIN);

    expect(escaped).toEqual([]);
  });

  it('accepts a value of exactly the longest length', () => {
    const value = `/${'a'.repeat(2047)}`;

    const result = safeRedirectPath(value, FALLBACK);

    expect(result).toBe(value);
  });
});
