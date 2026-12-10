import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { createHttpClient, type HttpClient, type HttpClientSession } from '../../../src/core/http/http-client';
import { type AccessTokenStore, createAccessTokenStore } from '../../../src/core/session/access-token-store';
import { createRefreshCoordinator } from '../../../src/core/session/refresh-coordinator';

const OLD_TOKEN = 'fake-old-token';
const NEW_TOKEN = 'fake-new-token';

interface Call {
  url: string;
  init: RequestInit;
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

function unauthenticated(): Response {
  return jsonResponse({ code: 'UNAUTHENTICATED' }, 401);
}

function authorizationOf(call: Call | undefined): string | undefined {
  return (call?.init.headers as Record<string, string> | undefined)?.Authorization;
}

/** API fake: answers `401` unless the request carries one of the accepted tokens. */
function fakeApi(acceptedTokens: readonly string[]): { fetchFn: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const call = { url, init: init ?? {} };
    calls.push(call);
    const authorization = authorizationOf(call);
    const accepted = acceptedTokens.some((token) => authorization === `Bearer ${token}`);
    return Promise.resolve(accepted ? jsonResponse({ ok: true }) : unauthenticated());
  };
  return { fetchFn, calls };
}

interface Setup {
  client: HttpClient;
  store: AccessTokenStore;
  refresh: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
  onSessionExpired: ReturnType<typeof vi.fn<() => void>>;
}

function setup(
  fetchFn: typeof fetch,
  refreshImpl: () => Promise<string | null>,
  extra: Partial<HttpClientSession> = {},
): Setup {
  const store = createAccessTokenStore();
  store.set(OLD_TOKEN);
  const refresh = vi.fn(refreshImpl);
  const coordinator = createRefreshCoordinator(refresh);
  const onSessionExpired = vi.fn<() => void>();
  const client = createHttpClient({
    baseUrl: '/api',
    fetchFn,
    session: {
      tokenStore: store,
      refreshSession: () => coordinator.refresh(),
      onSessionExpired,
      ...extra,
    },
  });
  return { client, store, refresh, onSessionExpired };
}

/** A session whose single refresh stays pending until `finishRefresh`; `joins` counts the requests that asked for it. */
function sharedRefreshSetup(fetchFn: typeof fetch): {
  client: HttpClient;
  store: AccessTokenStore;
  refresh: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
  joins: () => number;
  finishRefresh: (token: string | null) => void;
} {
  let finish: (token: string | null) => void = () => undefined;
  let joinCount = 0;
  const refresh = vi.fn(
    () =>
      new Promise<string | null>((resolve) => {
        finish = resolve;
      }),
  );
  const coordinator = createRefreshCoordinator(refresh);
  const store = createAccessTokenStore();
  store.set(OLD_TOKEN);
  const client = createHttpClient({
    baseUrl: '/api',
    fetchFn,
    session: {
      tokenStore: store,
      refreshSession: () => {
        joinCount++;
        return coordinator.refresh();
      },
    },
  });
  return {
    client,
    store,
    refresh,
    joins: () => joinCount,
    finishRefresh: (token) => {
      finish(token);
    },
  };
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error: unknown) {
    return error;
  }
  throw new Error('Expected the promise to reject.');
}

describe('createHttpClient with a session', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the access token as a Bearer header', async () => {
    const api = fakeApi([OLD_TOKEN]);
    const { client } = setup(api.fetchFn, () => Promise.resolve(null));

    await client.get('/teams');

    expect(authorizationOf(api.calls[0])).toBe(`Bearer ${OLD_TOKEN}`);
  });

  it('sends no Authorization header without a token', async () => {
    const api = fakeApi([]);
    const fetchFn: typeof fetch = (input, init) => {
      void api.fetchFn(input, init);
      return Promise.resolve(jsonResponse({}));
    };
    const { client, store } = setup(fetchFn, () => Promise.resolve(null));
    store.clear();

    await client.get('/teams');

    expect(api.calls[0]?.init.headers).not.toHaveProperty('Authorization');
  });

  it('sends no Authorization header without a session', async () => {
    const api = fakeApi([]);
    const fetchFn: typeof fetch = (input, init) => {
      void api.fetchFn(input, init);
      return Promise.resolve(jsonResponse({}));
    };
    const client = createHttpClient({ baseUrl: '/api', fetchFn });

    await client.get('/teams');

    expect(api.calls[0]?.init.headers).not.toHaveProperty('Authorization');
  });

  it('does not let the caller override the Authorization header', async () => {
    const api = fakeApi([OLD_TOKEN]);
    const { client } = setup(api.fetchFn, () => Promise.resolve(null));
    const options = { query: {}, headers: { Authorization: 'Bearer forged-token' } };

    await client.get('/teams', options);

    expect(authorizationOf(api.calls[0])).toBe(`Bearer ${OLD_TOKEN}`);
  });

  it('refreshes and retries once with the new token after a 401', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client, store, refresh } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));

    const result = await client.get('/teams');

    expect(result).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledOnce();
    expect(store.get()).toBe(NEW_TOKEN);
    expect(api.calls.map(authorizationOf)).toEqual([`Bearer ${OLD_TOKEN}`, `Bearer ${NEW_TOKEN}`]);
  });

  it('shares one refresh between two concurrent 401s and retries both', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client, refresh } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));

    const results = await Promise.all([client.get('/teams'), client.get('/players')]);

    expect(results).toEqual([{ ok: true }, { ok: true }]);
    expect(refresh).toHaveBeenCalledOnce();
    expect(api.calls.filter((call) => authorizationOf(call) === `Bearer ${NEW_TOKEN}`)).toHaveLength(2);
  });

  it('retries with a token refreshed by another request without refreshing again', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client, store, refresh } = setup(api.fetchFn, () => Promise.resolve(null));
    // The 401 arrives after another request already stored a new token.
    const pending = client.get('/teams');
    store.set(NEW_TOKEN);

    const result = await pending;

    expect(result).toEqual({ ok: true });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('does not refresh again when the retry also gets a 401', async () => {
    const api = fakeApi([]);
    const { client, store, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));

    const error = await caught(client.get('/teams'));

    expect(refresh).toHaveBeenCalledOnce();
    expect(api.calls).toHaveLength(2);
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(store.get()).toBeNull();
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('throws the original 401 error when the retry also gets a 401', async () => {
    const responses = [
      jsonResponse({ code: 'UNAUTHENTICATED' }, 401, { 'x-request-id': 'req-original' }),
      jsonResponse({ code: 'UNAUTHENTICATED' }, 401, { 'x-request-id': 'req-retry' }),
    ];
    let index = 0;
    const fetchFn: typeof fetch = () => Promise.resolve(responses[index++] ?? unauthenticated());
    const { client } = setup(fetchFn, () => Promise.resolve(NEW_TOKEN));

    const error = await caught(client.get('/teams'));

    expect(index).toBe(2);
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED', requestId: 'req-original' });
  });

  it('clears the token, expires the session once and throws the 401 when the refresh yields null', async () => {
    const api = fakeApi([]);
    const { client, store, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(null));

    const error = await caught(client.get('/teams'));

    expect(store.get()).toBeNull();
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(api.calls).toHaveLength(1);
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('treats a failed refresh like a lost session', async () => {
    const api = fakeApi([]);
    const { client, store, onSessionExpired } = setup(api.fetchFn, () =>
      Promise.reject(new Error(`refresh failed for ${OLD_TOKEN}`)),
    );

    const error = await caught(client.get('/teams'));

    expect(store.get()).toBeNull();
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(JSON.stringify(error)).not.toContain(OLD_TOKEN);
  });

  it('treats a rejecting refresh passed without a coordinator like a lost session', async () => {
    const api = fakeApi([]);
    const store = createAccessTokenStore();
    store.set(OLD_TOKEN);
    const onSessionExpired = vi.fn<() => void>();
    const client = createHttpClient({
      baseUrl: '/api',
      fetchFn: api.fetchFn,
      session: { tokenStore: store, refreshSession: () => Promise.reject(new Error('down')), onSessionExpired },
    });

    const error = await caught(client.get('/teams'));

    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(error).toMatchObject({ status: 401 });
  });

  it('treats a refresh that throws synchronously like a lost session', async () => {
    const api = fakeApi([]);
    const store = createAccessTokenStore();
    store.set(OLD_TOKEN);
    const onSessionExpired = vi.fn<() => void>();
    const client = createHttpClient({
      baseUrl: '/api',
      fetchFn: api.fetchFn,
      session: {
        tokenStore: store,
        refreshSession: () => {
          throw new Error('bug');
        },
        onSessionExpired,
      },
    });

    const error = await caught(client.get('/teams'));

    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(store.isExpired()).toBe(true);
    expect(error).toMatchObject({ status: 401 });
  });

  it('passes the session generation to the refresh', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const store = createAccessTokenStore();
    store.set(OLD_TOKEN);
    const refreshSession = vi.fn((_generation: number) => Promise.resolve<string | null>(NEW_TOKEN));
    const client = createHttpClient({
      baseUrl: '/api',
      fetchFn: api.fetchFn,
      session: { tokenStore: store, refreshSession },
    });

    await client.get('/teams');

    expect(refreshSession).toHaveBeenCalledWith(store.generation());
  });

  it.each([
    ['a network failure', new ApiError({ status: 0, code: 'NETWORK_ERROR' })],
    ['throttling', new ApiError({ status: 429, code: 'TOO_MANY_REQUESTS' })],
    ['a server error', new ApiError({ status: 503, code: 'UNEXPECTED_RESPONSE' })],
  ])('keeps the session and throws the refresh error after %s', async (_label: string, failure: ApiError) => {
    const api = fakeApi([]);
    const { client, store, onSessionExpired } = setup(api.fetchFn, () => Promise.reject(failure));

    const error = await caught(client.get('/teams'));

    expect(error).toBe(failure);
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(store.isExpired()).toBe(false);
    expect(store.get()).toBe(OLD_TOKEN);
    expect(api.calls).toHaveLength(1);
  });

  it.each(['TimeoutError', 'AbortError'])(
    'keeps the session and throws NETWORK_ERROR when the refresh fails with %s',
    async (name: string) => {
      const api = fakeApi([]);
      const { client, store, onSessionExpired } = setup(api.fetchFn, () =>
        Promise.reject(new DOMException('cut', name)),
      );

      const error = await caught(client.get('/teams'));

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
      expect(onSessionExpired).not.toHaveBeenCalled();
      expect(store.isExpired()).toBe(false);
    },
  );

  it('does not notify when the store reports the session was already expired', async () => {
    const api = fakeApi([]);
    const { client, store, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(null));
    vi.spyOn(store, 'expire').mockReturnValue(false);

    const error = await caught(client.get('/teams'));

    expect(error).toMatchObject({ status: 401 });
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('expires the session when the refresh is rejected with a 403', async () => {
    const api = fakeApi([]);
    const { client, store, onSessionExpired } = setup(api.fetchFn, () =>
      Promise.reject(new ApiError({ status: 403, code: 'FORBIDDEN' })),
    );

    const error = await caught(client.get('/teams'));

    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(store.isExpired()).toBe(true);
  });

  it('shares one transient refresh failure among concurrent 401s without expiring', async () => {
    const api = fakeApi([]);
    const failure = new ApiError({ status: 0, code: 'NETWORK_ERROR' });
    const { client, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.reject(failure));

    const errors = await Promise.all([caught(client.get('/teams')), caught(client.get('/players'))]);

    expect(errors).toEqual([failure, failure]);
    expect(refresh).toHaveBeenCalledOnce();
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('drops a transient refresh failure when the session ended during the refresh', async () => {
    const api = fakeApi([]);
    let failRefresh: (reason: ApiError) => void = () => undefined;
    const { client, store, refresh } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((_resolve, reject) => {
          failRefresh = reject;
        }),
    );
    const pending = caught(client.get('/teams'));
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.clear();

    failRefresh(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    const error = await pending;

    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('expires the session without an onSessionExpired callback', async () => {
    const api = fakeApi([]);
    const store = createAccessTokenStore();
    store.set(OLD_TOKEN);
    const client = createHttpClient({
      baseUrl: '/api',
      fetchFn: api.fetchFn,
      session: { tokenStore: store, refreshSession: () => Promise.resolve(null) },
    });

    const error = await caught(client.get('/teams'));

    expect(store.get()).toBeNull();
    expect(error).toMatchObject({ status: 401 });
  });

  it('does not refresh when a session endpoint gets a 401', async () => {
    const api = fakeApi([]);
    const { client, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN), {
      isAuthRequest: (path) => path === '/auth/refresh',
    });

    const error = await caught(client.post('/auth/refresh'));

    expect(refresh).not.toHaveBeenCalled();
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(api.calls).toHaveLength(1);
    expect(error).toMatchObject({ status: 401 });
  });

  it('refreshes on an UNAUTHENTICATED code even with another status', async () => {
    let call = 0;
    const fetchFn: typeof fetch = () =>
      Promise.resolve(call++ === 0 ? jsonResponse({ code: 'UNAUTHENTICATED' }, 419) : jsonResponse({ ok: true }));
    const { client, refresh } = setup(fetchFn, () => Promise.resolve(NEW_TOKEN));

    const result = await client.get('/teams');

    expect(result).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('sends the same JSON body again on the retry', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));

    await client.post('/teams', { body: { name: 'Team A' } });

    expect(api.calls.map((call) => call.init.body)).toEqual(['{"name":"Team A"}', '{"name":"Team A"}']);
    expect(api.calls[1]?.init.method).toBe('POST');
    expect(api.calls[1]?.url).toBe('/api/teams');
  });

  it('retries with the same abort signal', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));
    const controller = new AbortController();

    await client.get('/teams', { signal: controller.signal });

    expect(api.calls[1]?.init.signal).toBe(controller.signal);
  });

  it('does not refresh when the request was aborted', async () => {
    const controller = new AbortController();
    const fetchFn: typeof fetch = () => {
      controller.abort();
      return Promise.resolve(unauthenticated());
    };
    const { client, refresh, onSessionExpired } = setup(fetchFn, () => Promise.resolve(NEW_TOKEN));

    const error = await caught(client.get('/teams', { signal: controller.signal }));

    expect(refresh).not.toHaveBeenCalled();
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(error).toMatchObject({ status: 401 });
  });

  it('does not retry when the request is aborted during the refresh', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const controller = new AbortController();
    const { client } = setup(api.fetchFn, () => {
      controller.abort();
      return Promise.resolve(NEW_TOKEN);
    });

    const error = await caught(client.get('/teams', { signal: controller.signal }));

    expect(api.calls).toHaveLength(1);
    expect(error).toBe(controller.signal.reason);
  });

  it.each([
    ['a 403', () => Promise.resolve(jsonResponse({ code: 'FORBIDDEN' }, 403)), 'FORBIDDEN'],
    ['a 500', () => Promise.resolve(jsonResponse({ code: 'INTERNAL_ERROR' }, 500)), 'INTERNAL_ERROR'],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch')), 'NETWORK_ERROR'],
  ])('does not refresh after %s', async (_label: string, respond: () => Promise<Response>, code: string) => {
    const { client, refresh, onSessionExpired, store } = setup(respond, () => Promise.resolve(NEW_TOKEN));

    const error = await caught(client.get('/teams'));

    expect(error).toMatchObject({ code });
    expect(refresh).not.toHaveBeenCalled();
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(store.get()).toBe(OLD_TOKEN);
  });

  it('does not refresh when the retry fails with another error', async () => {
    let call = 0;
    const fetchFn: typeof fetch = () =>
      Promise.resolve(call++ === 0 ? unauthenticated() : jsonResponse({ code: 'FORBIDDEN' }, 403));
    const { client, refresh, onSessionExpired, store } = setup(fetchFn, () => Promise.resolve(NEW_TOKEN));

    const error = await caught(client.get('/teams'));

    expect(error).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(refresh).toHaveBeenCalledOnce();
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(store.get()).toBe(NEW_TOKEN);
  });

  it('shares one refresh among five concurrent 401s and retries each once', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client, refresh } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));
    const paths = ['/a', '/b', '/c', '/d', '/e'];

    const results = await Promise.all(paths.map((path) => client.get(path)));

    expect(results).toHaveLength(5);
    expect(refresh).toHaveBeenCalledOnce();
    expect(api.calls).toHaveLength(10);
    for (const path of paths) {
      expect(api.calls.filter((call) => call.url === `/api${path}`)).toHaveLength(2);
    }
  });

  it('sends the refreshed token on a request that starts after the refresh', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client, refresh } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));
    await client.get('/teams');

    await client.get('/players');

    expect(refresh).toHaveBeenCalledOnce();
    expect(authorizationOf(api.calls[2])).toBe(`Bearer ${NEW_TOKEN}`);
    expect(api.calls).toHaveLength(3);
  });

  it('expires once without a second refresh when the token from another request is also rejected', async () => {
    const api = fakeApi([]);
    const { client, store, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));
    const pending = client.get('/teams');
    store.set(NEW_TOKEN);

    const error = await caught(pending);

    expect(refresh).not.toHaveBeenCalled();
    expect(api.calls).toHaveLength(2);
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(store.get()).toBeNull();
    expect(error).toMatchObject({ status: 401 });
  });

  it('shares one failed refresh among concurrent 401s and fails each request with its 401', async () => {
    const api = fakeApi([]);
    const { client, store, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(null));

    const errors = await Promise.all([caught(client.get('/teams')), caught(client.get('/players'))]);

    expect(refresh).toHaveBeenCalledOnce();
    expect(api.calls).toHaveLength(2);
    expect(store.get()).toBeNull();
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(errors).toEqual([expect.any(ApiError), expect.any(ApiError)]);
  });

  it('refreshes once and expires the session once for five concurrent 401s with a failed refresh', async () => {
    const api = fakeApi([]);
    const { client, store, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(null));
    const paths = ['/a', '/b', '/c', '/d', '/e'];

    const errors = await Promise.all(paths.map((path) => caught(client.get(path))));

    expect(refresh).toHaveBeenCalledOnce();
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(store.isExpired()).toBe(true);
    expect(errors.every((error) => error instanceof ApiError && error.status === 401)).toBe(true);
  });

  it('expires the session once when several retries get a 401', async () => {
    const api = fakeApi([]);
    const { client, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));

    await Promise.all([caught(client.get('/teams')), caught(client.get('/players')), caught(client.get('/games'))]);

    expect(refresh).toHaveBeenCalledOnce();
    expect(onSessionExpired).toHaveBeenCalledOnce();
  });

  it('throws a 401 without refreshing or notifying again while the session is expired', async () => {
    const api = fakeApi([]);
    const { client, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(null));
    await caught(client.get('/teams'));

    const error = await caught(client.get('/players'));

    expect(refresh).toHaveBeenCalledOnce();
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(api.calls).toHaveLength(2);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('refreshes again after a new session starts on an expired session', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client, store, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(null));
    await caught(client.get('/teams'));
    store.start('fake-login-token');
    refresh.mockImplementation(() => Promise.resolve(NEW_TOKEN));

    const result = await client.get('/players');

    expect(result).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(store.isExpired()).toBe(false);
  });

  it('does not revive an expired session with a refresh that finishes after the expiry', async () => {
    const refreshes: ((token: string | null) => void)[] = [];
    let releaseRetry: () => void = () => undefined;
    let call = 0;
    const fetchFn: typeof fetch = (_input, init) => {
      call++;
      if (call === 2) {
        // The retry of the first request is held until the second request started its own refresh.
        return new Promise((resolve) => {
          releaseRetry = () => {
            resolve(unauthenticated());
          };
        });
      }
      const accepted = (init?.headers as Record<string, string>).Authorization === 'Bearer fake-late-token';
      return Promise.resolve(accepted ? jsonResponse({ ok: true }) : unauthenticated());
    };
    const { client, store, onSessionExpired } = setup(
      fetchFn,
      () => new Promise<string | null>((resolve) => refreshes.push(resolve)),
    );
    const first = caught(client.get('/teams'));
    await vi.waitFor(() => {
      expect(refreshes).toHaveLength(1);
    });
    refreshes[0]?.(NEW_TOKEN);
    await vi.waitFor(() => {
      expect(call).toBe(2);
    });
    const second = caught(client.get('/players'));
    await vi.waitFor(() => {
      expect(refreshes).toHaveLength(2);
    });
    releaseRetry();
    await first;

    refreshes[1]?.('fake-late-token');
    const error = await second;

    expect(error).toMatchObject({ status: 401 });
    expect(store.get()).toBeNull();
    expect(store.isExpired()).toBe(true);
    expect(onSessionExpired).toHaveBeenCalledOnce();
  });

  it('does not store a token from a refresh that finishes after the token was cleared', async () => {
    const api = fakeApi([NEW_TOKEN]);
    let finishRefresh: (token: string | null) => void = () => undefined;
    const { client, store, refresh } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const pending = caught(client.get('/teams'));
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.clear();

    finishRefresh(NEW_TOKEN);
    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(store.get()).toBeNull();
    expect(api.calls).toHaveLength(1);
  });

  it('does not refresh a 401 that arrives after the token was cleared', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client, store, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));
    // Logout happens while the request is in flight.
    const pending = caught(client.get('/teams'));
    store.clear();

    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(refresh).not.toHaveBeenCalled();
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(store.get()).toBeNull();
    expect(api.calls).toHaveLength(1);
  });

  it('does not retry with the token of a login that happened after a logout while the request was in flight', async () => {
    const api = fakeApi(['fake-login-token']);
    const { client, store, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));
    const pending = caught(client.post('/teams', { body: { name: 'Team A' } }));
    store.clear();
    store.start('fake-login-token');

    const error = await pending;

    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(refresh).not.toHaveBeenCalled();
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(api.calls).toHaveLength(1);
    expect(store.get()).toBe('fake-login-token');
  });

  it('does not retry with the token of a login that happened after a logout during the refresh', async () => {
    const api = fakeApi([NEW_TOKEN, 'fake-login-token']);
    let finishRefresh: (token: string | null) => void = () => undefined;
    const { client, store, refresh, onSessionExpired } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const pending = caught(client.get('/teams'));
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.clear();
    store.start('fake-login-token');

    finishRefresh(NEW_TOKEN);
    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(api.calls).toHaveLength(1);
    expect(store.get()).toBe('fake-login-token');
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('retries a POST once after a refresh, because a 401 means the API did nothing', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));

    const result = await client.post('/teams', { body: { name: 'Team A' } });

    expect(result).toEqual({ ok: true });
    expect(api.calls.map((call) => call.init.method)).toEqual(['POST', 'POST']);
  });

  it('does not expire a new login when the retry of the old session gets a 401', async () => {
    let releaseRetry: () => void = () => undefined;
    let call = 0;
    const fetchFn: typeof fetch = () => {
      call++;
      if (call === 2) {
        return new Promise((resolve) => {
          releaseRetry = () => {
            resolve(unauthenticated());
          };
        });
      }
      return Promise.resolve(unauthenticated());
    };
    const { client, store, onSessionExpired } = setup(fetchFn, () => Promise.resolve(NEW_TOKEN));
    const pending = caught(client.get('/teams'));
    await vi.waitFor(() => {
      expect(call).toBe(2);
    });
    store.clear();
    store.start('fake-login-token');

    releaseRetry();
    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(store.get()).toBe('fake-login-token');
    expect(store.isExpired()).toBe(false);
  });

  it('does not store a token from a refresh that started before a logout and was joined after it', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const pre = sharedRefreshSetup(api.fetchFn);
    const beforeLogout = caught(pre.client.get('/teams'));
    await vi.waitFor(() => {
      expect(pre.joins()).toBe(1);
    });
    pre.store.clear();
    const afterLogout = pre.client.get('/players').catch((error: unknown) => error);
    await vi.waitFor(() => {
      expect(pre.joins()).toBe(2);
    });

    pre.finishRefresh(NEW_TOKEN);
    await Promise.all([beforeLogout, afterLogout]);

    expect(pre.refresh).toHaveBeenCalledOnce();
    expect(pre.store.get()).toBeNull();
    expect(api.calls.some((call) => authorizationOf(call) === `Bearer ${NEW_TOKEN}`)).toBe(false);
  });

  it('does not replace a new login with a refresh that started before the logout', async () => {
    const api = fakeApi([NEW_TOKEN, 'fake-login-token']);
    const pre = sharedRefreshSetup(api.fetchFn);
    const beforeLogout = caught(pre.client.get('/teams'));
    await vi.waitFor(() => {
      expect(pre.joins()).toBe(1);
    });
    pre.store.clear();
    const afterLogout = pre.client.get('/players').catch((error: unknown) => error);
    await vi.waitFor(() => {
      expect(pre.joins()).toBe(2);
    });
    pre.store.start('fake-login-token');

    pre.finishRefresh(NEW_TOKEN);
    await Promise.all([beforeLogout, afterLogout]);

    expect(pre.refresh).toHaveBeenCalledOnce();
    expect(pre.store.get()).toBe('fake-login-token');
  });

  it('keeps a login that happens while a refresh that will fail is in flight', async () => {
    const api = fakeApi(['fake-login-token']);
    let finishRefresh: (token: string | null) => void = () => undefined;
    const { client, store, refresh, onSessionExpired } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const pending = client.get('/teams').catch((error: unknown) => error);
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.start('fake-login-token');

    finishRefresh(null);
    await pending;

    expect(store.get()).toBe('fake-login-token');
    expect(store.isExpired()).toBe(false);
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('does not retry with a login token when the request is aborted during the refresh', async () => {
    const api = fakeApi(['fake-login-token']);
    const controller = new AbortController();
    let finishRefresh: (token: string | null) => void = () => undefined;
    const { client, store, refresh } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const pending = caught(client.get('/teams', { signal: controller.signal }));
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.start('fake-login-token');
    controller.abort();

    finishRefresh(NEW_TOKEN);
    await pending;

    expect(api.calls).toHaveLength(1);
    expect(store.get()).toBe('fake-login-token');
  });

  it('does not retry with the token of a login without logout that happens while a refresh that will fail is in flight', async () => {
    const api = fakeApi(['fake-login-token']);
    let finishRefresh: (token: string | null) => void = () => undefined;
    const { client, store, refresh, onSessionExpired } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const pending = caught(client.get('/teams'));
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.start('fake-login-token');

    finishRefresh(null);
    const error = await pending;

    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(refresh).toHaveBeenCalledOnce();
    expect(api.calls).toHaveLength(1);
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(store.get()).toBe('fake-login-token');
  });

  it('does not retry with the token of a login without logout that happens while the request is in flight', async () => {
    const api = fakeApi(['fake-login-token']);
    const { client, store, refresh } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));
    const pending = caught(client.post('/teams', { body: { name: 'Team A' } }));
    store.start('fake-login-token');

    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(refresh).not.toHaveBeenCalled();
    expect(api.calls).toHaveLength(1);
    expect(store.get()).toBe('fake-login-token');
  });

  it('keeps a login that happens while a successful refresh is in flight and retries with neither token', async () => {
    const api = fakeApi([NEW_TOKEN, 'fake-login-token']);
    let finishRefresh: (token: string | null) => void = () => undefined;
    const { client, store, refresh } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const pending = caught(client.get('/teams'));
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.start('fake-login-token');

    finishRefresh(NEW_TOKEN);
    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(store.get()).toBe('fake-login-token');
    expect(api.calls).toHaveLength(1);
  });

  it('retries with a token renewed in the same session while a refresh that will fail is in flight', async () => {
    const api = fakeApi(['fake-renewed-token']);
    let finishRefresh: (token: string | null) => void = () => undefined;
    const { client, store, refresh } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const pending = client.get('/teams');
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.set('fake-renewed-token');

    finishRefresh(null);
    const result = await pending;

    expect(result).toEqual({ ok: true });
    expect(authorizationOf(api.calls[1])).toBe('Bearer fake-renewed-token');
  });

  it('expires once without a second refresh when a token renewed during a failed refresh is rejected on the retry', async () => {
    const api = fakeApi([]);
    let finishRefresh: (token: string | null) => void = () => undefined;
    const { client, store, refresh, onSessionExpired } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const pending = caught(client.get('/teams'));
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.set('fake-renewed-token');

    finishRefresh(null);
    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(refresh).toHaveBeenCalledOnce();
    expect(api.calls).toHaveLength(2);
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(store.isExpired()).toBe(true);
  });

  it('keeps a login without retrying when the request is aborted during a refresh that fails', async () => {
    const api = fakeApi(['fake-login-token']);
    const controller = new AbortController();
    let finishRefresh: (token: string | null) => void = () => undefined;
    const { client, store, refresh, onSessionExpired } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const pending = caught(client.get('/teams', { signal: controller.signal }));
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.start('fake-login-token');
    controller.abort();

    finishRefresh(null);
    await pending;

    expect(api.calls).toHaveLength(1);
    expect(store.get()).toBe('fake-login-token');
    expect(store.isExpired()).toBe(false);
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('reuses a token set by another refresh when a request sent without a token gets a 401', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client, store, refresh } = setup(api.fetchFn, () => Promise.resolve('fake-unused-token'));
    store.clear();
    const pending = client.get('/teams');
    store.set(NEW_TOKEN);

    const result = await pending;

    expect(result).toEqual({ ok: true });
    expect(refresh).not.toHaveBeenCalled();
    expect(authorizationOf(api.calls[0])).toBeUndefined();
    expect(authorizationOf(api.calls[1])).toBe(`Bearer ${NEW_TOKEN}`);
  });

  it('does not expire the session when it is cleared during the retry', async () => {
    let releaseRetry: () => void = () => undefined;
    let call = 0;
    const fetchFn: typeof fetch = () => {
      call++;
      if (call === 2) {
        return new Promise((resolve) => {
          releaseRetry = () => {
            resolve(unauthenticated());
          };
        });
      }
      return Promise.resolve(unauthenticated());
    };
    const { client, store, onSessionExpired } = setup(fetchFn, () => Promise.resolve(NEW_TOKEN));
    const pending = caught(client.get('/teams'));
    await vi.waitFor(() => {
      expect(call).toBe(2);
    });
    store.clear();

    releaseRetry();
    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(store.isExpired()).toBe(false);
    expect(store.get()).toBeNull();
  });

  it('does not refresh a 401 that arrives after the session expired elsewhere', async () => {
    const api = fakeApi([]);
    const { client, store, refresh, onSessionExpired } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));
    const pending = caught(client.get('/teams'));
    store.expire();

    const error = await pending;

    expect(error).toMatchObject({ status: 401 });
    expect(refresh).not.toHaveBeenCalled();
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(api.calls).toHaveLength(1);
  });

  it('drops a late refresh for every request that shared it when the session expires meanwhile', async () => {
    const api = fakeApi([NEW_TOKEN]);
    let finishRefresh: (token: string | null) => void = () => undefined;
    const { client, store, refresh, onSessionExpired } = setup(
      api.fetchFn,
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const pending = [caught(client.get('/teams')), caught(client.get('/players'))];
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    store.expire();

    finishRefresh(NEW_TOKEN);
    const errors = await Promise.all(pending);

    expect(errors).toEqual([expect.objectContaining({ status: 401 }), expect.objectContaining({ status: 401 })]);
    expect(store.get()).toBeNull();
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(api.calls).toHaveLength(2);
  });

  it('never puts the token in the URL', async () => {
    const api = fakeApi([NEW_TOKEN]);
    const { client } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));

    await client.get('/teams', { query: { page: 1 } });

    expect(api.calls.some((call) => call.url.includes(OLD_TOKEN) || call.url.includes(NEW_TOKEN))).toBe(false);
    expect(api.calls.every((call) => call.init.credentials === 'include')).toBe(true);
  });

  it('never writes the token to web storage during a refresh', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const api = fakeApi([NEW_TOKEN]);
    const { client } = setup(api.fetchFn, () => Promise.resolve(NEW_TOKEN));

    await client.get('/teams');

    expect(setItem).not.toHaveBeenCalled();
  });
});

describe('createHttpClient with skipSessionRefresh', () => {
  it('throws the 401 without refreshing, retrying or expiring the session', async () => {
    const { fetchFn, calls } = fakeApi([NEW_TOKEN]);
    const { client, store, refresh, onSessionExpired } = setup(fetchFn, () => Promise.resolve(NEW_TOKEN));

    const error = await client
      .put('/me/password', { body: {}, skipSessionRefresh: true })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(refresh).not.toHaveBeenCalled();
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
    expect(store.get()).toBe(OLD_TOKEN);
    expect(store.isExpired()).toBe(false);
  });
});
