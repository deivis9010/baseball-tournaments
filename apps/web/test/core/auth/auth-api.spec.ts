import { AUTH_PATHS, CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from '@baseball-tournaments/contracts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createAuthApi,
  isAccessTokenResponse,
  LOGOUT_TIMEOUT_MS,
  REFRESH_TIMEOUT_MS,
} from '../../../src/core/auth/auth-api';
import { ApiError } from '../../../src/core/http/api-error';

const FAKE_TOKEN = 'fake-access-token';

interface Call {
  url: string;
  init: RequestInit;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function fakeFetch(respond: () => Promise<Response>): { fetchFn: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init: init ?? {} });
    return respond();
  };
  return { fetchFn, calls };
}

function headersOf(call: Call | undefined): Record<string, string> {
  return (call?.init.headers ?? {}) as Record<string, string>;
}

describe('isAccessTokenResponse', () => {
  it('accepts a token with a positive lifetime', () => {
    expect(isAccessTokenResponse({ accessToken: FAKE_TOKEN, expiresIn: 900 })).toBe(true);
  });

  it.each([
    ['null', null],
    ['a string', FAKE_TOKEN],
    ['an empty token', { accessToken: '', expiresIn: 900 }],
    ['a token that is not a string', { accessToken: 1, expiresIn: 900 }],
    ['a missing lifetime', { accessToken: FAKE_TOKEN }],
    ['a zero lifetime', { accessToken: FAKE_TOKEN, expiresIn: 0 }],
    ['an infinite lifetime', { accessToken: FAKE_TOKEN, expiresIn: Number.POSITIVE_INFINITY }],
  ])('rejects %s', (_label: string, value: unknown) => {
    expect(isAccessTokenResponse(value)).toBe(false);
  });
});

describe('createAuthApi', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects a refresh that gets no answer in time with NETWORK_ERROR', async () => {
    vi.useFakeTimers();
    const fetchFn: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn });

    const pending = authApi.refresh().catch((reason: unknown) => reason);
    await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS);
    const error = await pending;

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('does not time out a refresh that answered in time', async () => {
    vi.useFakeTimers();
    const fake = fakeFetch(() => Promise.resolve(jsonResponse({ accessToken: FAKE_TOKEN, expiresIn: 900 })));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    const response = await authApi.refresh();
    await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS);

    expect(response).toEqual({ accessToken: FAKE_TOKEN, expiresIn: 900 });
    expect(fake.calls[0]?.init.signal?.aborted).toBe(false);
  });

  it('logs in with the credentials and returns the token', async () => {
    const fake = fakeFetch(() => Promise.resolve(jsonResponse({ accessToken: FAKE_TOKEN, expiresIn: 900 })));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    const response = await authApi.login({ email: 'someone@example.test', password: 'fake-password-123' });

    expect(response).toEqual({ accessToken: FAKE_TOKEN, expiresIn: 900 });
    expect(fake.calls[0]?.url).toBe(`/api${AUTH_PATHS.LOGIN}`);
    expect(fake.calls[0]?.init.method).toBe('POST');
    expect(fake.calls[0]?.init.body).toBe('{"email":"someone@example.test","password":"fake-password-123"}');
  });

  it('rejects a login answered with a body that is not a token', async () => {
    const fake = fakeFetch(() => Promise.resolve(jsonResponse({ ok: true })));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    const error = await authApi
      .login({ email: 'someone@example.test', password: 'fake-password-123' })
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });

  it('rethrows a rejected login with its code', async () => {
    const fake = fakeFetch(() => Promise.resolve(jsonResponse({ code: 'INVALID_CREDENTIALS' }, 401)));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    const error = await authApi
      .login({ email: 'someone@example.test', password: 'fake-password-123' })
      .catch((reason: unknown) => reason);

    expect(error).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
  });

  it('refreshes with the cookie, the CSRF header and no Authorization header', async () => {
    const fake = fakeFetch(() => Promise.resolve(jsonResponse({ accessToken: FAKE_TOKEN, expiresIn: 900 })));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    const response = await authApi.refresh();

    expect(response).toEqual({ accessToken: FAKE_TOKEN, expiresIn: 900 });
    expect(fake.calls[0]?.url).toBe(`/api${AUTH_PATHS.REFRESH}`);
    expect(fake.calls[0]?.init.method).toBe('POST');
    expect(fake.calls[0]?.init.credentials).toBe('include');
    expect(headersOf(fake.calls[0])[CSRF_HEADER_NAME]).toBe(CSRF_HEADER_VALUE);
    expect(headersOf(fake.calls[0])).not.toHaveProperty('Authorization');
  });

  it('returns null when the refresh gets a 401', async () => {
    const fake = fakeFetch(() => Promise.resolve(jsonResponse({ code: 'UNAUTHENTICATED' }, 401)));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    const response = await authApi.refresh();

    expect(response).toBeNull();
  });

  it('returns null when the refresh body is malformed', async () => {
    const fake = fakeFetch(() => Promise.resolve(jsonResponse({ accessToken: 42 })));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    const response = await authApi.refresh();

    expect(response).toBeNull();
  });

  it('rejects with NETWORK_ERROR when the refresh gets no response', async () => {
    const fake = fakeFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    const error = await authApi.refresh().catch((reason: unknown) => reason);

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it.each([
    ['a 401', () => Promise.resolve(jsonResponse({ code: 'UNAUTHENTICATED' }, 401))],
    ['a 500', () => Promise.resolve(jsonResponse({ code: 'INTERNAL_ERROR' }, 500))],
    ['no response', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('leaves no refresh timer pending after %s', async (_label: string, respond: () => Promise<Response>) => {
    vi.useFakeTimers();
    const fake = fakeFetch(respond);
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    await authApi.refresh().catch(() => undefined);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects a logout that gets no answer in time with NETWORK_ERROR', async () => {
    vi.useFakeTimers();
    const fetchFn: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn });

    const pending = authApi.logout().catch((reason: unknown) => reason);
    await vi.advanceTimersByTimeAsync(LOGOUT_TIMEOUT_MS);
    const error = await pending;

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('leaves no logout timer pending and never aborts the request after a confirmed logout', async () => {
    vi.useFakeTimers();
    const fake = fakeFetch(() => Promise.resolve(new Response(null, { status: 204 })));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    await authApi.logout();
    await vi.advanceTimersByTimeAsync(LOGOUT_TIMEOUT_MS);

    expect(vi.getTimerCount()).toBe(0);
    expect(fake.calls[0]?.init.signal?.aborted).toBe(false);
  });

  it('rethrows a failed logout with its code and leaves no timer pending', async () => {
    vi.useFakeTimers();
    const fake = fakeFetch(() => Promise.resolve(jsonResponse({ code: 'CSRF_CHECK_FAILED' }, 403)));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    const error = await authApi.logout().catch((reason: unknown) => reason);

    expect(error).toMatchObject({ status: 403, code: 'CSRF_CHECK_FAILED' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('logs out with the cookie and the CSRF header', async () => {
    const fake = fakeFetch(() => Promise.resolve(new Response(null, { status: 204 })));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    await authApi.logout();

    expect(fake.calls[0]?.url).toBe(`/api${AUTH_PATHS.LOGOUT}`);
    expect(fake.calls[0]?.init.method).toBe('POST');
    expect(fake.calls[0]?.init.credentials).toBe('include');
    expect(headersOf(fake.calls[0])[CSRF_HEADER_NAME]).toBe(CSRF_HEADER_VALUE);
  });

  it('resets the password with the link token in the body', async () => {
    const fake = fakeFetch(() => Promise.resolve(new Response(null, { status: 204 })));
    const authApi = createAuthApi({ baseUrl: '/api', fetchFn: fake.fetchFn });

    await authApi.resetPassword({ token: 'fake-link-token', newPassword: 'fake-password-123' });

    expect(fake.calls[0]?.url).toBe(`/api${AUTH_PATHS.PASSWORD_RESET}`);
    expect(fake.calls[0]?.init.body).toBe('{"token":"fake-link-token","newPassword":"fake-password-123"}');
  });
});
