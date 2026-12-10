import type { MeResponse } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { createApiClient } from '../../../src/core/http/api-client';
import { createAccessTokenStore } from '../../../src/core/session/access-token-store';
import type { CrossTabLock } from '../../../src/core/session/cross-tab-lock';
import { createPendingLogoutFlag } from '../../../src/core/session/pending-logout';
import { createSessionConfig } from '../../../src/core/session/session-config';
import { createSessionController } from '../../../src/core/session/session-controller';
import { buildMe, fakeAccessToken } from '../../builders/me-response';
import { createChannelHub, createFakeSession } from '../../helpers/fake-session';

const CREDENTIALS = { email: 'board@example.test', password: 'not-a-real-password' };
const OTHER_USER_ID = '665f1c2a9b1e8a00dddddddd';

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const passThroughLock: CrossTabLock = { run: (task) => task() };

describe('identity window after another tab signs in', () => {
  it.each([
    ['the restore refresh succeeds', false],
    ['the restore refresh gets no response', true],
  ])(
    'never replays a request of the shown account as the account that signed in elsewhere when %s',
    async (_label, restoreRefreshFails) => {
      const hub = createChannelHub();
      const previous = buildMe();
      const next = buildMe({ id: OTHER_USER_ID, email: 'board@example.test' });
      let cookieAccount: MeResponse = previous;
      // Refresh 0 is the boot and answers at once. Refresh 1 is the restore after `signedIn` and refresh 2
      // the one of the request's 401; they wait and are released in that order, like the FIFO lock.
      const heldRefreshes: (() => void)[] = [];
      let refreshCount = 0;
      const refresh = () => {
        const call = refreshCount++;
        const answer = { accessToken: fakeAccessToken(cookieAccount.id), expiresIn: 900 };
        if (call === 0) {
          return Promise.resolve(answer);
        }
        return new Promise<typeof answer>((resolve, reject) => {
          heldRefreshes.push(() => {
            if (call === 1 && restoreRefreshFails) {
              reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
              return;
            }
            resolve(answer);
          });
        });
      };
      const tokenStore = createAccessTokenStore();
      const authorizations: (string | null)[] = [];
      const fetchFn: typeof fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const authorization = new Headers(init?.headers).get('authorization');
        if (url.endsWith('/me')) {
          const sub = authorization === `Bearer ${fakeAccessToken(next.id)}` ? next : previous;
          return Promise.resolve(
            authorization === null ? jsonResponse({ code: 'UNAUTHENTICATED' }, 401) : jsonResponse(sub),
          );
        }
        authorizations.push(authorization);
        return Promise.resolve(
          authorization === null ? jsonResponse({ code: 'UNAUTHENTICATED' }, 401) : jsonResponse({ saved: true }),
        );
      };
      const sessionConfig = createSessionConfig({
        onExpired: () => {
          controller.handleExpired();
        },
        authApi: { refresh },
        lock: passThroughLock,
        isCurrentIdentity: (accessToken) => controller.isCurrentIdentity(accessToken),
      });
      const apiClient = createApiClient({ sessionConfig, tokenStore, baseUrl: '/api', fetchFn });
      const controller = createSessionController({
        authApi: { login: vi.fn(), logout: vi.fn(), resetPassword: vi.fn() },
        changePassword: vi.fn(),
        refreshSession: sessionConfig.refreshSession,
        loadMe: () => apiClient.get('/me') as Promise<MeResponse>,
        tokenStore,
        openChannel: hub.open,
        pendingLogout: createPendingLogoutFlag(null),
      });
      const other = createFakeSession({ signInAs: next, openChannel: hub.open });
      controller.start();
      other.controller.start();
      await flush();
      expect(controller.getState()).toEqual({ status: 'authenticated', me: previous });

      cookieAccount = next;
      await other.controller.signIn(CREDENTIALS);
      // The UI of the previous account is still mounted: a save started now...
      const save = apiClient.post('/games/fake-game/result', { body: { home: 3, away: 2 } }).catch(() => 'rejected');
      await flush();
      for (const release of heldRefreshes.splice(0)) {
        release();
      }
      await flush();
      for (const release of heldRefreshes.splice(0)) {
        release();
      }
      await save;
      await flush();

      // ...must never reach the API as the account that signed in on the other tab.
      expect(authorizations).not.toContain(`Bearer ${fakeAccessToken(next.id)}`);
    },
  );
});
