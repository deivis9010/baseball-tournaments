import type { MeResponse } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { createAccessTokenStore } from '../../../src/core/session/access-token-store';
import type { CrossTabLock } from '../../../src/core/session/cross-tab-lock';
import { createPendingLogoutFlag } from '../../../src/core/session/pending-logout';
import { createSessionConfig } from '../../../src/core/session/session-config';
import { createSessionController, type SessionState } from '../../../src/core/session/session-controller';
import { buildMe, fakeAccessToken } from '../../builders/me-response';
import { createChannelHub, createFakeSession } from '../../helpers/fake-session';

const CREDENTIALS = { email: 'scorer@example.test', password: 'not-a-real-password' };
const OTHER_USER_ID = '665f1c2a9b1e8a00cccccccc';

/** Lets pending promise callbacks run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}

function signOutErrorCode(state: SessionState): string | undefined {
  return state.status === 'anonymous' ? state.signOutError?.code : undefined;
}

/** A promise the test settles by hand. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void } {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function throwingStorage(): Storage {
  const fail = () => {
    throw new Error('Storage disabled.');
  };
  return { length: 0, clear: fail, getItem: fail, key: fail, removeItem: fail, setItem: fail };
}

const passThroughLock: CrossTabLock = { run: (task) => task() };

describe('session controller sign out edges', () => {
  it('settles both calls and stays signed out when sign out is pressed twice at once', async () => {
    const { controller, tokenStore, logout, pendingLogout } = createFakeSession({ me: buildMe() });
    await controller.restore();

    await Promise.all([controller.signOut(), controller.signOut()]);

    expect(logout).toHaveBeenCalledTimes(2);
    expect(tokenStore.get()).toBeNull();
    expect(pendingLogout.isSet()).toBe(false);
    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it('forgets the pending logout when the later of two concurrent sign outs is confirmed', async () => {
    let calls = 0;
    const { controller, pendingLogout } = createFakeSession({
      me: buildMe(),
      logout: () =>
        calls++ === 0 ? Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })) : Promise.resolve(),
    });
    await controller.restore();

    await Promise.all([controller.signOut(), controller.signOut()]);

    // The logout is idempotent and the second one revoked the session: nothing is left to confirm.
    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
    expect(pendingLogout.isSet()).toBe(false);
  });

  it('does not resurrect the boot token when the user signs out while the refresh is in flight', async () => {
    const boot = deferred<string | null>();
    const { controller, tokenStore } = createFakeSession({ me: buildMe(), refresh: () => boot.promise });
    const restoring = controller.restore();

    await controller.signOut();
    boot.resolve(fakeAccessToken(buildMe().id));
    await restoring;

    expect(tokenStore.get()).toBeNull();
    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it('reports the unconfirmed logout and keeps the token out when the logout fails during a refresh', async () => {
    const boot = deferred<string | null>();
    const { controller, tokenStore, pendingLogout } = createFakeSession({
      me: buildMe(),
      refresh: () => boot.promise,
      logout: () => Promise.reject(new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE' })),
    });
    const restoring = controller.restore();

    await controller.signOut();
    boot.resolve(fakeAccessToken(buildMe().id));
    await restoring;

    expect(tokenStore.get()).toBeNull();
    expect(pendingLogout.isSet()).toBe(true);
    expect(signOutErrorCode(controller.getState())).toBe('LOGOUT_UNCONFIRMED');
  });

  it('never rejects and still reports the unconfirmed logout when the storage throws', async () => {
    const pendingLogout = createPendingLogoutFlag(throwingStorage());
    const { controller } = createFakeSession({
      me: buildMe(),
      logout: () => Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
      pendingLogout,
    });
    await controller.restore();

    await expect(controller.signOut()).resolves.toBeUndefined();

    expect(pendingLogout.isSet()).toBe(true);
    expect(signOutErrorCode(controller.getState())).toBe('LOGOUT_UNCONFIRMED');
  });

  it('retries the pending logout instead of refreshing when the user retries after the API was unreachable', async () => {
    let reachable = false;
    const { controller, pendingLogout, refresh, logout } = createFakeSession({
      me: buildMe(),
      refresh: () =>
        reachable
          ? Promise.resolve(fakeAccessToken(buildMe().id))
          : Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
    });
    await controller.restore();
    pendingLogout.set();

    reachable = true;
    await controller.restore();

    expect(refresh).toHaveBeenCalledOnce();
    expect(logout).toHaveBeenCalledOnce();
    expect(pendingLogout.isSet()).toBe(false);
    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it('does not leave a pending logout behind when the user signed in again before the old logout failed', async () => {
    const oldLogout = deferred<undefined>();
    const { controller, pendingLogout } = createFakeSession({ me: buildMe(), logout: () => oldLogout.promise });
    await controller.restore();

    const signingOut = controller.signOut();
    await controller.signIn(CREDENTIALS);
    oldLogout.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    await signingOut;

    // The flag would make the next boot revoke the new session the user just started.
    expect(controller.getState().status).toBe('authenticated');
    expect(pendingLogout.isSet()).toBe(false);
  });

  describe('same account signing in from another tab', () => {
    it.each([
      ['no account (a non-transient error)', new ApiError({ status: 200, code: 'UNEXPECTED_RESPONSE' }), 'anonymous'],
      ['no connection', new ApiError({ status: 0, code: 'NETWORK_ERROR' }), 'unavailable'],
    ])('leaves the authenticated state when reloading the account fails with %s', async (_label, failure, status) => {
      const hub = createChannelHub();
      const me = buildMe();
      const first = createFakeSession({ signInAs: me, openChannel: hub.open });
      let meFails = false;
      const secondStore = createAccessTokenStore();
      const second = createSessionController({
        authApi: { login: vi.fn(), logout: vi.fn(), resetPassword: vi.fn() },
        changePassword: vi.fn(),
        refreshSession: () => Promise.resolve(fakeAccessToken(me.id)),
        loadMe: () => (meFails ? Promise.reject(failure) : Promise.resolve(me)),
        tokenStore: secondStore,
        openChannel: hub.open,
        pendingLogout: createPendingLogoutFlag(null),
      });
      first.controller.start();
      second.start();
      await flush();
      const statuses: string[] = [];
      second.subscribe(() => statuses.push(second.getState().status));

      meFails = true;
      await first.controller.signIn(CREDENTIALS);
      await flush();

      expect(statuses).toEqual([status]);
      expect(second.getState().status).toBe(status);
      if (status === 'anonymous') {
        expect(secondStore.get()).toBeNull();
      }
    });
  });

  describe('composed with the session config, like app/session.ts', () => {
    it('switches to the account that signed in on another tab instead of ending the session', async () => {
      const hub = createChannelHub();
      const previous = buildMe();
      const next = buildMe({ id: OTHER_USER_ID, email: 'board@example.test' });
      let cookieAccount: MeResponse = previous;
      const first = createFakeSession({ signInAs: next, openChannel: hub.open });
      const secondStore = createAccessTokenStore();
      // The same wiring as app/session.ts: the refresh checks the identity against the controller.
      const sessionConfig = createSessionConfig({
        onExpired: () => {
          second.handleExpired();
        },
        authApi: {
          refresh: () => Promise.resolve({ accessToken: fakeAccessToken(cookieAccount.id), expiresIn: 900 }),
        },
        lock: passThroughLock,
        isCurrentIdentity: (accessToken) => second.isCurrentIdentity(accessToken),
      });
      const second = createSessionController({
        authApi: { login: vi.fn(), logout: vi.fn(), resetPassword: vi.fn() },
        changePassword: vi.fn(),
        refreshSession: sessionConfig.refreshSession,
        loadMe: () => Promise.resolve(secondStore.get() === fakeAccessToken(next.id) ? next : previous),
        tokenStore: secondStore,
        openChannel: hub.open,
        pendingLogout: createPendingLogoutFlag(null),
      });
      first.controller.start();
      second.start();
      await flush();
      expect(second.getState()).toEqual({ status: 'authenticated', me: previous });

      cookieAccount = next;
      await first.controller.signIn(CREDENTIALS);
      await flush();

      expect(second.getState()).toEqual({ status: 'authenticated', me: next });
    });
  });
});
