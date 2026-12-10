import type { MeResponse } from '@baseball-tournaments/contracts/core';
import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { createAccessTokenStore } from '../../../src/core/session/access-token-store';
import { createPendingLogoutFlag } from '../../../src/core/session/pending-logout';
import type { SessionChannel } from '../../../src/core/session/session-channel';
import {
  createSessionController,
  type SessionController,
  type SessionState,
} from '../../../src/core/session/session-controller';
import { buildMe, fakeAccessToken } from '../../builders/me-response';
import { createChannelHub } from '../../helpers/fake-session';

const CHANGE = { currentPassword: 'old pass phrase', newPassword: 'a new long pass phrase' };

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

/** What the API knows of the one account behind the shared refresh cookie. */
interface FakeServer {
  account: MeResponse;
  tokenVersion: number;
}

function tokenOf(server: FakeServer): string {
  return `${fakeAccessToken(server.account.id)}-v${String(server.tokenVersion)}`;
}

interface Tab {
  controller: SessionController;
  states: SessionState['status'][];
  tokenStore: ReturnType<typeof createAccessTokenStore>;
}

/** A browser tab over the shared fake server: refresh reads the cookie, `GET /me` the account. */
function openTab(
  server: FakeServer,
  openChannel: () => SessionChannel,
  changePassword: () => Promise<{ accessToken: string; expiresIn: number }> = () =>
    Promise.reject(new Error('Not used by this tab.')),
): Tab {
  const tokenStore = createAccessTokenStore();
  const states: SessionState['status'][] = [];
  const controller = createSessionController({
    authApi: {
      login: () => Promise.reject(new Error('Not used.')),
      logout: () => Promise.resolve(),
      resetPassword: () => Promise.resolve(),
    },
    changePassword,
    refreshSession: () => Promise.resolve(tokenOf(server)),
    loadMe: () => Promise.resolve(server.account),
    tokenStore,
    openChannel,
    pendingLogout: createPendingLogoutFlag(null),
  });
  controller.subscribe(() => {
    states.push(controller.getState().status);
  });
  return { controller, states, tokenStore };
}

describe('password change seen from another tab of the same account', () => {
  it('releases the other tab from the forced change without unmounting its session', async () => {
    const hub = createChannelHub();
    const server: FakeServer = { account: buildMe({ mustChangePassword: true }), tokenVersion: 0 };
    const changingTab = openTab(server, hub.open, () => {
      server.tokenVersion++;
      server.account = { ...server.account, mustChangePassword: false };
      return Promise.resolve({ accessToken: tokenOf(server), expiresIn: 900 });
    });
    const otherTab = openTab(server, hub.open);
    changingTab.controller.start();
    otherTab.controller.start();
    await flush();
    otherTab.states.length = 0;

    await changingTab.controller.changePassword(CHANGE);
    await flush();

    const otherState = otherTab.controller.getState();
    expect(otherState.status === 'authenticated' && otherState.me.mustChangePassword).toBe(false);
    expect(otherTab.states).not.toContain('unknown');
    expect(otherTab.states).not.toContain('anonymous');
    expect(otherTab.tokenStore.get()).toBe(tokenOf(server));
  });

  it('keeps the tab that changed the password signed in after the broadcast', async () => {
    const hub = createChannelHub();
    const server: FakeServer = { account: buildMe(), tokenVersion: 0 };
    const changingTab = openTab(server, hub.open, () => {
      server.tokenVersion++;
      return Promise.resolve({ accessToken: tokenOf(server), expiresIn: 900 });
    });
    const otherTab = openTab(server, hub.open);
    changingTab.controller.start();
    otherTab.controller.start();
    await flush();

    await changingTab.controller.changePassword(CHANGE);
    await flush();

    expect(changingTab.controller.getState().status).toBe('authenticated');
    expect(changingTab.tokenStore.get()).toBe(tokenOf(server));
  });
});

describe('password change that loses a race with another change', () => {
  it('rejects with PASSWORD_CHANGE_CONFLICT and leaves the session, the token and the other tabs untouched', async () => {
    const hub = createChannelHub();
    const server: FakeServer = { account: buildMe(), tokenVersion: 0 };
    const conflict = new ApiError({ status: 409, code: 'PASSWORD_CHANGE_CONFLICT' });
    const changingTab = openTab(server, hub.open, () => Promise.reject(conflict));
    const otherTab = openTab(server, hub.open);
    changingTab.controller.start();
    otherTab.controller.start();
    await flush();
    const tokenBefore = changingTab.tokenStore.get();
    otherTab.states.length = 0;

    const error = await changingTab.controller.changePassword(CHANGE).catch((caught: unknown) => caught);
    await flush();

    expect(error).toBe(conflict);
    expect(changingTab.controller.getState().status).toBe('authenticated');
    expect(changingTab.tokenStore.get()).toBe(tokenBefore);
    expect(otherTab.states).toEqual([]);
  });
});
