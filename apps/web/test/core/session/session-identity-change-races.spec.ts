import type { MeResponse } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { createAccessTokenStore } from '../../../src/core/session/access-token-store';
import type { CrossTabLock } from '../../../src/core/session/cross-tab-lock';
import { createPendingLogoutFlag } from '../../../src/core/session/pending-logout';
import { createSessionConfig } from '../../../src/core/session/session-config';
import type { SessionEvent } from '../../../src/core/session/session-channel';
import { createSessionController, type SessionController } from '../../../src/core/session/session-controller';
import { buildMe, fakeAccessToken } from '../../builders/me-response';

const SECOND_ID = '665f1c2a9b1e8a00eeeeeeee';
const THIRD_ID = '665f1c2a9b1e8a00ffffffff';

/** Lets pending promise callbacks run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

const passThroughLock: CrossTabLock = { run: (task) => task() };

interface Tab {
  controller: SessionController;
  /** Sends an event as if another tab had broadcast it. */
  hear: (event: SessionEvent) => void;
  /** Account behind the shared refresh cookie. */
  setCookieAccount: (account: MeResponse | 'unreachable') => void;
  /** Refreshes made by the HTTP client (never with `acceptIdentityChange`). */
  clientRefresh: () => Promise<string | null>;
}

/** A tab wired like `app/session.ts`: the real session config checks the identity of every refresh. */
function createTab(accounts: readonly MeResponse[], first: MeResponse): Tab {
  let cookieAccount: MeResponse | 'unreachable' = first;
  let listener: (event: SessionEvent) => void = () => undefined;
  const tokenStore = createAccessTokenStore();
  const sessionConfig = createSessionConfig({
    onExpired: () => {
      controller.handleExpired();
    },
    authApi: {
      refresh: () =>
        cookieAccount === 'unreachable'
          ? Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' }))
          : Promise.resolve({ accessToken: fakeAccessToken(cookieAccount.id), expiresIn: 900 }),
    },
    lock: passThroughLock,
    isCurrentIdentity: (accessToken) => controller.isCurrentIdentity(accessToken),
  });
  const controller = createSessionController({
    authApi: { login: vi.fn(), logout: vi.fn(() => Promise.resolve()), resetPassword: vi.fn() },
    changePassword: vi.fn(),
    refreshSession: sessionConfig.refreshSession,
    loadMe: () => {
      const account = accounts.find((candidate) => fakeAccessToken(candidate.id) === tokenStore.get());
      return account === undefined ? Promise.reject(new Error('No account for this token.')) : Promise.resolve(account);
    },
    tokenStore,
    openChannel: () => ({
      post: () => undefined,
      subscribe: (next) => {
        listener = next;
        return () => undefined;
      },
      close: () => undefined,
    }),
    pendingLogout: createPendingLogoutFlag(null),
  });
  return {
    controller,
    hear: (event) => {
      listener(event);
    },
    setCookieAccount: (account) => {
      cookieAccount = account;
    },
    clientRefresh: () => sessionConfig.refreshSession(),
  };
}

describe('identity change races with the real session config', () => {
  const first = buildMe();
  const second = buildMe({ id: SECOND_ID, email: 'board@example.test' });
  const third = buildMe({ id: THIRD_ID, email: 'umpire@example.test' });
  const accounts = [first, second, third];

  it('still restores at boot with no identity check in the way', async () => {
    const tab = createTab(accounts, first);

    tab.controller.start();
    await flush();

    expect(tab.controller.getState()).toEqual({ status: 'authenticated', me: first });
  });

  it('accepts a client refresh of the same account after the boot', async () => {
    const tab = createTab(accounts, first);
    tab.controller.start();
    await flush();

    const token = await tab.clientRefresh();

    expect(token).toBe(fakeAccessToken(first.id));
  });

  it('stays signed out when a sign out follows a sign in from another tab at once', async () => {
    const tab = createTab(accounts, first);
    tab.controller.start();
    await flush();

    tab.setCookieAccount(second);
    tab.hear('signedIn');
    tab.hear('signedOut');
    await flush();

    expect(tab.controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it('ends on the last account when two sign ins from other tabs arrive at once', async () => {
    const tab = createTab(accounts, first);
    tab.controller.start();
    await flush();

    tab.setCookieAccount(second);
    tab.hear('signedIn');
    tab.setCookieAccount(third);
    tab.hear('signedIn');
    await flush();

    expect(tab.controller.getState()).toEqual({ status: 'authenticated', me: third });
  });

  it('recovers with the new account when the retry follows an unreachable restore after a sign in elsewhere', async () => {
    const tab = createTab(accounts, first);
    tab.controller.start();
    await flush();
    tab.setCookieAccount('unreachable');
    tab.hear('signedIn');
    await flush();
    expect(tab.controller.getState().status).toBe('unavailable');

    tab.setCookieAccount(second);
    await tab.controller.restore();

    expect(tab.controller.getState()).toEqual({ status: 'authenticated', me: second });
  });

  it('rejects a client refresh while the account is changing and the API was unreachable', async () => {
    const tab = createTab(accounts, first);
    tab.controller.start();
    await flush();
    tab.setCookieAccount('unreachable');
    tab.hear('signedIn');
    await flush();

    tab.setCookieAccount(second);
    const token = await tab.clientRefresh();

    expect(token).toBeNull();
  });
});
