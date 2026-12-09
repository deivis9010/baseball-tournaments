import { ACCOUNT_PATHS, AUTH_PATHS, CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from '@baseball-tournaments/contracts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAuthApi, REFRESH_TIMEOUT_MS } from '../../../src/core/auth/auth-api';
import { createApiClient } from '../../../src/core/http/api-client';
import type { HttpClient } from '../../../src/core/http/http-client';
import { type AccessTokenStore, createAccessTokenStore } from '../../../src/core/session/access-token-store';
import { type CrossTabLock, createCrossTabLock } from '../../../src/core/session/cross-tab-lock';
import { createSessionConfig } from '../../../src/core/session/session-config';

const OLD_TOKEN = 'fake-old-token';
const NEW_TOKEN = 'fake-new-token';
const LOGIN_TOKEN = 'fake-login-token';
const REFRESH_URL = `/api${AUTH_PATHS.REFRESH}`;

interface Call {
  url: string;
  init: RequestInit;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function unauthenticated(): Response {
  return jsonResponse({ code: 'UNAUTHENTICATED' }, 401);
}

function headersOf(call: Call | undefined): Record<string, string> {
  return (call?.init.headers ?? {}) as Record<string, string>;
}

/**
 * API fake: the refresh endpoint answers with `refreshResponse`; any other path answers `200` only to
 * the accepted tokens and `401` otherwise.
 */
function fakeApi(
  refreshResponse: () => Promise<Response>,
  acceptedTokens: readonly string[] = [NEW_TOKEN],
): { fetchFn: typeof fetch; calls: Call[]; dataCalls: () => Call[]; refreshCalls: () => Call[] } {
  const calls: Call[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const call = { url, init: init ?? {} };
    calls.push(call);
    if (url === REFRESH_URL) {
      return refreshResponse();
    }
    const authorization = headersOf(call).Authorization;
    const accepted = acceptedTokens.some((token) => authorization === `Bearer ${token}`);
    return Promise.resolve(accepted ? jsonResponse({ ok: true }) : unauthenticated());
  };
  return {
    fetchFn,
    calls,
    dataCalls: () => calls.filter((call) => call.url !== REFRESH_URL),
    refreshCalls: () => calls.filter((call) => call.url === REFRESH_URL),
  };
}

function countingLock(): { lock: CrossTabLock; runs: () => number } {
  let runs = 0;
  return {
    runs: () => runs,
    lock: {
      run: (task) => {
        runs++;
        return task();
      },
    },
  };
}

interface Setup {
  client: HttpClient;
  store: AccessTokenStore;
  onExpired: ReturnType<typeof vi.fn<() => void>>;
  lockRuns: () => number;
}

/** The app composition (`app/session.ts`) with a fake `fetch`, a fake lock and its own store. */
function setup(fetchFn: typeof fetch): Setup {
  const store = createAccessTokenStore();
  store.set(OLD_TOKEN);
  const onExpired = vi.fn<() => void>();
  const fake = countingLock();
  const authApi = createAuthApi({ baseUrl: '/api', fetchFn });
  const client = createApiClient({
    sessionConfig: createSessionConfig({ onExpired, authApi, lock: fake.lock }),
    tokenStore: store,
    baseUrl: '/api',
    fetchFn,
  });
  return { client, store, onExpired, lockRuns: fake.runs };
}

function refreshedToken(): Promise<Response> {
  return Promise.resolve(jsonResponse({ accessToken: NEW_TOKEN, expiresIn: 900 }));
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error: unknown) {
    return error;
  }
  throw new Error('Expected the promise to reject.');
}

describe('createApiClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('exposes every HTTP method', () => {
    const { client } = setup(fakeApi(refreshedToken).fetchFn);

    const methods = Object.keys(client).sort();

    expect(methods).toEqual(['delete', 'get', 'patch', 'post', 'put']);
  });

  it('refreshes through the API and retries with the refreshed token after a 401', async () => {
    const api = fakeApi(refreshedToken);
    const { client, store, onExpired } = setup(api.fetchFn);

    const result = await client.get('/teams');

    expect(result).toEqual({ ok: true });
    expect(api.dataCalls().map((call) => headersOf(call).Authorization)).toEqual([
      `Bearer ${OLD_TOKEN}`,
      `Bearer ${NEW_TOKEN}`,
    ]);
    expect(store.get()).toBe(NEW_TOKEN);
    expect(onExpired).not.toHaveBeenCalled();
  });

  it('sends the refresh with the cookie and the CSRF header, under the lock', async () => {
    const api = fakeApi(refreshedToken);
    const { client, lockRuns } = setup(api.fetchFn);

    await client.get('/teams');

    const [refreshCall] = api.refreshCalls();
    expect(refreshCall?.init.method).toBe('POST');
    expect(refreshCall?.init.credentials).toBe('include');
    expect(headersOf(refreshCall)[CSRF_HEADER_NAME]).toBe(CSRF_HEADER_VALUE);
    expect(headersOf(refreshCall)).not.toHaveProperty('Authorization');
    expect(lockRuns()).toBe(1);
  });

  it('sends the CSRF header with every request', async () => {
    const api = fakeApi(refreshedToken);
    const { client } = setup(api.fetchFn);

    await client.post('/teams', { body: { name: 'Team A' } });

    expect(api.calls).toHaveLength(3);
    expect(api.calls.every((call) => headersOf(call)[CSRF_HEADER_NAME] === CSRF_HEADER_VALUE)).toBe(true);
  });

  it('refreshes once and retries each request for five concurrent 401s', async () => {
    const api = fakeApi(refreshedToken);
    const { client, lockRuns } = setup(api.fetchFn);
    const paths = ['/a', '/b', '/c', '/d', '/e'];

    const results = await Promise.all(paths.map((path) => client.get(path)));

    expect(results).toHaveLength(5);
    expect(api.refreshCalls()).toHaveLength(1);
    expect(lockRuns()).toBe(1);
    expect(api.dataCalls()).toHaveLength(10);
  });

  it('expires the session and notifies once when the refresh gets a 401', async () => {
    const api = fakeApi(() => Promise.resolve(unauthenticated()));
    const { client, store, onExpired } = setup(api.fetchFn);

    const errors = await Promise.all([caught(client.get('/teams')), caught(client.get('/players'))]);

    expect(errors).toEqual([
      expect.objectContaining({ status: 401, code: 'UNAUTHENTICATED' }),
      expect.objectContaining({ status: 401, code: 'UNAUTHENTICATED' }),
    ]);
    expect(api.refreshCalls()).toHaveLength(1);
    expect(onExpired).toHaveBeenCalledOnce();
    expect(store.isExpired()).toBe(true);
    expect(store.get()).toBeNull();
  });

  it('expires the session when the refresh body is malformed', async () => {
    const api = fakeApi(() => Promise.resolve(jsonResponse({ token: NEW_TOKEN })));
    const { client, store, onExpired } = setup(api.fetchFn);

    const error = await caught(client.get('/teams'));

    expect(error).toMatchObject({ status: 401 });
    expect(onExpired).toHaveBeenCalledOnce();
    expect(store.isExpired()).toBe(true);
  });

  it('keeps the session and throws NETWORK_ERROR when the refresh gets no response', async () => {
    const api = fakeApi(() => Promise.reject(new TypeError('Failed to fetch')));
    const { client, store, onExpired } = setup(api.fetchFn);

    const error = await caught(client.get('/teams'));

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    expect(onExpired).not.toHaveBeenCalled();
    expect(store.isExpired()).toBe(false);
  });

  it('does not retry an in-flight request with the identity of a login made after a logout', async () => {
    const api = fakeApi(refreshedToken, [NEW_TOKEN, LOGIN_TOKEN]);
    const { client, store, onExpired } = setup(api.fetchFn);
    const pending = caught(client.post('/teams', { body: { name: 'Team A' } }));
    store.clear();
    store.start(LOGIN_TOKEN);

    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(api.dataCalls()).toHaveLength(1);
    expect(api.refreshCalls()).toHaveLength(0);
    expect(api.calls.some((call) => headersOf(call).Authorization === `Bearer ${LOGIN_TOKEN}`)).toBe(false);
    expect(store.get()).toBe(LOGIN_TOKEN);
    expect(onExpired).not.toHaveBeenCalled();
  });

  it('does not retry an in-flight request with the identity of a login made without a logout', async () => {
    const api = fakeApi(refreshedToken, [NEW_TOKEN, LOGIN_TOKEN]);
    const { client, store, onExpired } = setup(api.fetchFn);
    const pending = caught(client.get('/teams'));
    store.start(LOGIN_TOKEN);

    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(api.dataCalls()).toHaveLength(1);
    expect(api.refreshCalls()).toHaveLength(0);
    expect(store.get()).toBe(LOGIN_TOKEN);
    expect(onExpired).not.toHaveBeenCalled();
  });

  it('times out a hung refresh as NETWORK_ERROR, keeps the session and releases the lock', async () => {
    vi.useFakeTimers();
    let hangNextRefresh = true;
    const api = fakeApi(refreshedToken);
    const hungFetch: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === REFRESH_URL && hangNextRefresh) {
        hangNextRefresh = false;
        // This refresh never answers; it only ends when its signal aborts.
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
      }
      return api.fetchFn(input, init);
    };
    const store = createAccessTokenStore();
    store.set(OLD_TOKEN);
    const onExpired = vi.fn<() => void>();
    const client = createApiClient({
      sessionConfig: createSessionConfig({
        onExpired,
        authApi: createAuthApi({ baseUrl: '/api', fetchFn: hungFetch }),
        lock: createCrossTabLock('session-refresh', undefined),
      }),
      tokenStore: store,
      baseUrl: '/api',
      fetchFn: hungFetch,
    });

    const pending = caught(client.get('/teams'));
    await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS);
    const error = await pending;
    const later = await client.get('/players');

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    expect(onExpired).not.toHaveBeenCalled();
    expect(later).toEqual({ ok: true });
    expect(store.get()).toBe(NEW_TOKEN);
    expect(store.isExpired()).toBe(false);
  });

  it('keeps the refreshed token only in memory', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const api = fakeApi(refreshedToken);
    const { client } = setup(api.fetchFn);

    await client.get('/teams');

    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
  });
  it.each(Object.values(AUTH_PATHS))('does not refresh when the session endpoint %s gets a 401', async (path) => {
    const api = fakeApi(() => Promise.resolve(unauthenticated()));
    const { client, onExpired } = setup(api.fetchFn);

    const error = await caught(client.post(path));

    expect(error).toMatchObject({ status: 401 });
    expect(api.calls).toHaveLength(1);
    expect(onExpired).not.toHaveBeenCalled();
  });

  it('refreshes and retries when the account endpoint gets a 401', async () => {
    const api = fakeApi(refreshedToken);
    const { client } = setup(api.fetchFn);

    const result = await client.get(ACCOUNT_PATHS.ME);

    expect(result).toEqual({ ok: true });
    expect(api.refreshCalls()).toHaveLength(1);
  });

  it('keeps the session generation after a successful refresh, so later 401s can refresh again', async () => {
    let refreshes = 0;
    const api = fakeApi(() => {
      refreshes++;
      return Promise.resolve(jsonResponse({ accessToken: `fake-token-${String(refreshes)}`, expiresIn: 900 }));
    }, ['fake-token-1', 'fake-token-2']);
    const { client, store } = setup(api.fetchFn);
    const generationBefore = store.generation();

    await client.get('/teams');
    store.set('fake-stale-token');
    await client.get('/players');

    expect(store.generation()).toBe(generationBefore);
    expect(api.refreshCalls()).toHaveLength(2);
    expect(store.get()).toBe('fake-token-2');
  });

  it('serializes the refreshes of two tabs and sends the second one only after the first rotated the cookie', async () => {
    const sharedLock = createCrossTabLock('session-refresh', undefined);
    let cookie = 'fake-cookie-1';
    const sentCookies: string[] = [];
    let releaseFirst: () => void = () => undefined;
    const fetchFn: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url !== REFRESH_URL) {
        const authorization = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
        return Promise.resolve(
          authorization.startsWith('Bearer fake-cookie') ? jsonResponse({ ok: true }) : unauthenticated(),
        );
      }
      sentCookies.push(cookie);
      const rotatedFrom = cookie;
      const answer = (): Response => {
        cookie = `${rotatedFrom}-rotated`;
        return jsonResponse({ accessToken: `fake-cookie-token-${rotatedFrom}`, expiresIn: 900 });
      };
      if (sentCookies.length === 1) {
        return new Promise((resolve) => {
          releaseFirst = () => {
            resolve(answer());
          };
        });
      }
      return Promise.resolve(answer());
    };
    const tabs = [0, 1].map(() => {
      const store = createAccessTokenStore();
      store.set(OLD_TOKEN);
      const authApi = createAuthApi({ baseUrl: '/api', fetchFn });
      const client = createApiClient({
        sessionConfig: createSessionConfig({ onExpired: vi.fn(), authApi, lock: sharedLock }),
        tokenStore: store,
        baseUrl: '/api',
        fetchFn,
      });
      return { client, store };
    });
    const [tabA, tabB] = tabs;

    const pendingA = tabA?.client.get('/teams');
    const pendingB = tabB?.client.get('/teams');
    await vi.waitFor(() => {
      expect(sentCookies).toHaveLength(1);
    });
    await Promise.resolve();
    const refreshesWhileFirstHeld = sentCookies.length;
    releaseFirst();
    await Promise.all([pendingA, pendingB]);

    expect(refreshesWhileFirstHeld).toBe(1);
    expect(sentCookies).toEqual(['fake-cookie-1', 'fake-cookie-1-rotated']);
    expect(tabA?.store.get()).not.toBe(tabB?.store.get());
  });
});
