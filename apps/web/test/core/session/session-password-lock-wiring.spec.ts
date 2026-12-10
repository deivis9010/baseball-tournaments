import type { AccessTokenResponse } from '@baseball-tournaments/contracts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { changePassword, fetchMe, PASSWORD_CHANGE_TIMEOUT_MS } from '../../../src/core/auth/account-api';
import { createApiClient } from '../../../src/core/http/api-client';
import { createAccessTokenStore } from '../../../src/core/session/access-token-store';
import { createCrossTabLock } from '../../../src/core/session/cross-tab-lock';
import { createPendingLogoutFlag } from '../../../src/core/session/pending-logout';
import { createSessionConfig } from '../../../src/core/session/session-config';
import { createSessionController } from '../../../src/core/session/session-controller';
import { buildMe, fakeAccessToken } from '../../builders/me-response';

const CHANGE = { currentPassword: 'old pass phrase', newPassword: 'a new long pass phrase' };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/**
 * The app's real wiring (session config, in-tab lock, API client, account API, controller) over a fake
 * API whose valid access token the test controls.
 */
function wiredApp({ hangPasswordChange = false }: { hangPasswordChange?: boolean } = {}) {
  const me = buildMe();
  const tokens = {
    boot: `${fakeAccessToken(me.id)}-boot`,
    renewed: `${fakeAccessToken(me.id)}-renewed`,
    afterChange: `${fakeAccessToken(me.id)}-after-change`,
  };
  let validToken = tokens.boot;
  let refreshes = 0;
  const requests: string[] = [];
  const tokenStore = createAccessTokenStore();
  const lock = createCrossTabLock('test-wiring-lock', undefined);
  const refresh = vi.fn((): Promise<AccessTokenResponse | null> => {
    refreshes++;
    // The first refresh is the boot; a later one renews an access token that expired.
    validToken = refreshes === 1 ? tokens.boot : tokens.renewed;
    return Promise.resolve({ accessToken: validToken, expiresIn: 900 });
  });
  const fetchFn: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    requests.push(`${method} ${url}`);
    const authorization = new Headers(init?.headers).get('authorization');
    if (authorization !== `Bearer ${validToken}`) {
      return Promise.resolve(jsonResponse({ code: 'UNAUTHENTICATED' }, 401));
    }
    if (url.endsWith('/me/password') && method === 'PUT' && hangPasswordChange) {
      // Never answers; stops only when its signal aborts, as fetch does.
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted.', 'AbortError'));
        });
      });
    }
    if (url.endsWith('/me/password') && method === 'PUT') {
      validToken = tokens.afterChange;
      return Promise.resolve(jsonResponse({ accessToken: tokens.afterChange, expiresIn: 900 }));
    }
    if (url.endsWith('/me')) {
      return Promise.resolve(jsonResponse(me));
    }
    return Promise.resolve(jsonResponse({ code: 'NOT_FOUND' }, 404));
  };
  const sessionConfig = createSessionConfig({
    onExpired: () => {
      controller.handleExpired();
    },
    authApi: { refresh },
    lock,
    isCurrentIdentity: (accessToken) => controller.isCurrentIdentity(accessToken),
  });
  const apiClient = createApiClient({ sessionConfig, tokenStore, baseUrl: '/api', fetchFn });
  const controller = createSessionController({
    authApi: { login: vi.fn(), logout: vi.fn(() => Promise.resolve()), resetPassword: vi.fn() },
    refreshSession: sessionConfig.refreshSession,
    loadMe: () => fetchMe(apiClient),
    changePassword: (body) => changePassword(apiClient, body),
    runExclusive: (task) => sessionConfig.runExclusive(task),
    tokenStore,
    openChannel: () => undefined,
    pendingLogout: createPendingLogoutFlag(null),
  });
  return {
    controller,
    apiClient,
    refresh,
    tokenStore,
    tokens,
    requests,
    expireAccessToken: () => {
      validToken = 'fake-token-nobody-holds';
    },
  };
}

/** Rejects if `promise` has not settled after many turns of the event loop: a deadlock guard. */
async function settlesSoon<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error('Still pending: the refresh lock was never released.'));
    }, 2000);
  });
  try {
    return await Promise.race([promise, guard]);
  } finally {
    clearTimeout(timer);
  }
}

describe('password change through the real lock and HTTP client', () => {
  it('renews an expired access token outside the lock and completes the change without a deadlock', async () => {
    const app = wiredApp();
    await app.controller.restore();
    app.expireAccessToken();

    await settlesSoon(app.controller.changePassword(CHANGE));

    expect(app.controller.getState().status).toBe('authenticated');
    expect(app.tokenStore.get()).toBe(app.tokens.afterChange);
    expect(app.requests.filter((request) => request === 'PUT /api/me/password')).toHaveLength(2);
  });

  it('changes the password with a valid access token in one request', async () => {
    const app = wiredApp();
    await app.controller.restore();

    await settlesSoon(app.controller.changePassword(CHANGE));

    expect(app.tokenStore.get()).toBe(app.tokens.afterChange);
    expect(app.requests.filter((request) => request === 'PUT /api/me/password')).toHaveLength(1);
  });
});

describe('password change that gets no answer', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fails as NETWORK_ERROR after the timeout and releases the refresh lock for the other requests', async () => {
    vi.useFakeTimers();
    const app = wiredApp({ hangPasswordChange: true });
    await app.controller.restore();
    const refreshesBefore = app.refresh.mock.calls.length;
    const change = app.controller.changePassword(CHANGE).catch((caught: unknown) => caught);
    await vi.advanceTimersByTimeAsync(0);
    app.expireAccessToken();
    const otherRequest = app.apiClient.get('/me');
    await vi.advanceTimersByTimeAsync(PASSWORD_CHANGE_TIMEOUT_MS - 1);
    expect(app.refresh.mock.calls.length).toBe(refreshesBefore);

    await vi.advanceTimersByTimeAsync(1);

    expect(await change).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    await expect(otherRequest).resolves.toMatchObject({ id: expect.any(String) as unknown });
    expect(app.refresh.mock.calls.length).toBe(refreshesBefore + 1);
    expect(app.controller.getState().status).toBe('authenticated');
    expect(vi.getTimerCount()).toBe(0);
  });
});
