import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiClient, authApi, sessionController } from '../../src/app/session';
import { accessTokenStore } from '../../src/core/session/access-token-store';
import { buildMe, fakeAccessToken } from '../builders/me-response';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** Fake API: answers by path, so no request leaves the test. */
function stubApi(answers: Record<string, () => Response>): void {
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const answer = Object.entries(answers).find(([path]) => url.endsWith(path))?.[1];
    return Promise.resolve(answer?.() ?? jsonResponse({ code: 'ROUTE_NOT_FOUND' }, 404));
  });
}

describe('app session composition', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    accessTokenStore.clear();
  });

  it('exposes the API client and the auth calls', () => {
    const clientMethods = Object.keys(apiClient).sort();
    const authMethods = Object.keys(authApi).sort();

    expect(clientMethods).toEqual(['delete', 'get', 'patch', 'post', 'put']);
    expect(authMethods).toEqual(['login', 'logout', 'refresh', 'resetPassword']);
  });

  it('restores the session through the refresh cookie and GET /me', async () => {
    const me = buildMe();
    stubApi({
      '/api/auth/refresh': () => jsonResponse({ accessToken: fakeAccessToken(me.id), expiresIn: 900 }),
      '/api/me': () => jsonResponse(me),
    });

    await sessionController.restore();

    expect(sessionController.getState()).toEqual({ status: 'authenticated', me });
  });

  it('turns the session state anonymous (expired) when the client cannot renew it', async () => {
    stubApi({
      '/api/auth/refresh': () => jsonResponse({ code: 'UNAUTHENTICATED' }, 401),
      '/api/me': () => jsonResponse({ code: 'UNAUTHENTICATED' }, 401),
    });
    accessTokenStore.start('fake-old-token');

    await apiClient.get('/me').catch(() => undefined);

    expect(sessionController.getState()).toEqual({ status: 'anonymous', reason: 'expired' });
  });

  it('ends the session when a refresh returns another account', async () => {
    const me = buildMe();
    let refreshAs = me.id;
    let meCalls = 0;
    stubApi({
      '/api/auth/refresh': () => jsonResponse({ accessToken: fakeAccessToken(refreshAs), expiresIn: 900 }),
      // The first GET /me loads the account; the next one is rejected, which forces a refresh.
      '/api/me': () => (meCalls++ === 0 ? jsonResponse(me) : jsonResponse({ code: 'UNAUTHENTICATED' }, 401)),
    });
    await sessionController.restore();
    refreshAs = '665f1c2a9b1e8a00bbbbbbbb';

    await apiClient.get('/me').catch(() => undefined);

    expect(sessionController.getState()).toEqual({ status: 'anonymous', reason: 'expired' });
  });
});
