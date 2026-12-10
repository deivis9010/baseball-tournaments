import type { MeResponse } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { createAccessTokenStore } from '../../../src/core/session/access-token-store';
import { createSessionController, type SessionController } from '../../../src/core/session/session-controller';
import { buildMe, fakeAccessToken } from '../../builders/me-response';
import { createChannelHub, createFakeSession } from '../../helpers/fake-session';

const OTHER_USER_ID = '665f1c2a9b1e8a00bbbbbbbb';

/** Lets pending promise callbacks run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}

interface ControlledTab {
  controller: SessionController;
  tokenStore: ReturnType<typeof createAccessTokenStore>;
  /** Resolves the oldest pending refresh with `token`. */
  finishRefresh: (token: string | null) => void;
}

/** A tab whose refreshes stay pending until the test finishes them, in order. */
function createControlledTab(open: () => ReturnType<ReturnType<typeof createChannelHub>['open']>): ControlledTab {
  const tokenStore = createAccessTokenStore();
  const pending: ((token: string | null) => void)[] = [];
  const accounts = new Map<string, MeResponse>([
    [fakeAccessToken(buildMe().id), buildMe()],
    [fakeAccessToken(OTHER_USER_ID), buildMe({ id: OTHER_USER_ID, email: 'board@example.test' })],
  ]);
  const controller = createSessionController({
    authApi: { login: vi.fn(), logout: vi.fn(() => Promise.resolve()), resetPassword: vi.fn() },
    changePassword: vi.fn(),
    refreshSession: () =>
      new Promise<string | null>((resolve) => {
        pending.push(resolve);
      }),
    loadMe: () => {
      const account = accounts.get(tokenStore.get() ?? '');
      return account === undefined ? Promise.reject(new Error('No account for this token.')) : Promise.resolve(account);
    },
    tokenStore,
    openChannel: open,
  });
  return {
    controller,
    tokenStore,
    finishRefresh: (token) => {
      pending.shift()?.(token);
    },
  };
}

describe('session controller races', () => {
  it('stays signed out when another tab signs out while the boot refresh is pending', async () => {
    const hub = createChannelHub();
    const tab = createControlledTab(hub.open);
    const other = createFakeSession({ me: buildMe(), openChannel: hub.open });
    tab.controller.start();
    other.controller.start();
    await flush();

    await other.controller.signOut();
    tab.finishRefresh(fakeAccessToken(buildMe().id));
    await flush();

    expect(tab.tokenStore.get()).toBeNull();
    expect(tab.controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it('ignores the late boot result when another tab signs in meanwhile, and keeps the new account', async () => {
    const hub = createChannelHub();
    const tab = createControlledTab(hub.open);
    const newAccount = buildMe({ id: OTHER_USER_ID, email: 'board@example.test' });
    const other = createFakeSession({ signInAs: newAccount, openChannel: hub.open });
    tab.controller.start();
    other.controller.start();
    await flush();

    await other.controller.signIn({ email: 'board@example.test', password: 'not-a-real-password' });
    // The second restore (after the broadcast) finishes first with the new account...
    tab.finishRefresh(fakeAccessToken(buildMe().id));
    tab.finishRefresh(fakeAccessToken(OTHER_USER_ID));
    await flush();

    // ...the first one belonged to the boot started before the sign in: the tab follows the last restore.
    expect(tab.controller.getState()).toEqual({ status: 'authenticated', me: newAccount });
    expect(tab.tokenStore.get()).toBe(fakeAccessToken(OTHER_USER_ID));
  });

  // Changed by the approved review fix: sign out always ends the session on every tab, even when the
  // API does not confirm the logout (it is retried on the next boot).
  it('tells the other tabs to sign out even when the logout fails', async () => {
    const hub = createChannelHub();
    const failing = createFakeSession({
      me: buildMe(),
      logout: () => Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
      openChannel: hub.open,
    });
    const other = createFakeSession({ me: buildMe(), openChannel: hub.open });
    failing.controller.start();
    other.controller.start();
    await flush();

    await failing.controller.signOut();

    expect(other.controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it('marks the session expired once even when the boot account load is still pending', async () => {
    let finishMe: (me: MeResponse) => void = () => undefined;
    const tokenStore = createAccessTokenStore();
    const controller = createSessionController({
      authApi: { login: vi.fn(), logout: vi.fn(), resetPassword: vi.fn() },
      changePassword: vi.fn(),
      refreshSession: () => Promise.resolve(fakeAccessToken(buildMe().id)),
      loadMe: () =>
        new Promise<MeResponse>((resolve) => {
          finishMe = resolve;
        }),
      tokenStore,
      openChannel: () => undefined,
    });
    const boot = controller.restore();
    await flush();

    controller.handleExpired();
    finishMe(buildMe());
    await boot;

    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'expired' });
  });
});
