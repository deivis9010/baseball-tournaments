import { describe, expect, it } from 'vitest';

import { env, parseApiBaseUrl } from '../../../src/core/config/env';

describe('parseApiBaseUrl', () => {
  it.each([
    ['undefined', undefined],
    ['an empty string', ''],
  ])('defaults to /api when the value is %s', (_label: string, raw: string | undefined) => {
    const result = parseApiBaseUrl(raw);

    expect(result).toBe('/api');
  });

  it('keeps a same-origin path without its trailing slash', () => {
    const result = parseApiBaseUrl('/backend/api/');

    expect(result).toBe('/backend/api');
  });

  it('keeps an http(s) URL without its trailing slash', () => {
    const result = parseApiBaseUrl('https://api.example.test/api/');

    expect(result).toBe('https://api.example.test/api');
  });

  it.each([
    ['a protocol-relative URL', '//evil.example.test/api'],
    ['a path with a backslash', '/\\evil.example.test'],
    ['a path with a query', '/api?x=1'],
    ['a bare word', 'api'],
    ['another protocol', 'ftp://files.example.test'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a URL with credentials', 'https://user:pass@api.example.test'],
    ['a URL with a hash', 'https://api.example.test/api#x'],
    ['a data URL', 'data:text/plain,hello'],
    ['a URL with only a user name', 'http://user@api.example.test'],
    ['a path with whitespace', '/api v2'],
    ['a protocol-relative URL with a leading space', ' //evil.example.test'],
  ])('rejects %s', (_label: string, raw: string) => {
    const parse = (): string => parseApiBaseUrl(raw);

    expect(parse).toThrow('Invalid VITE_API_BASE_URL');
  });

  it('accepts an uppercase scheme and normalizes it', () => {
    const result = parseApiBaseUrl('HTTP://API.example.test/api');

    expect(result).toBe('http://api.example.test/api');
  });

  it('turns the root path into an empty base URL', () => {
    const result = parseApiBaseUrl('/');

    expect(result).toBe('');
  });

  it('exposes a valid base URL for the app', () => {
    const result = env.apiBaseUrl;

    expect(() => parseApiBaseUrl(result === '' ? '/' : result)).not.toThrow();
  });
});
