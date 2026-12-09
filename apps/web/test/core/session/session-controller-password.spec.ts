import type { AccessTokenResponse } from '@baseball-tournaments/contracts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { changePassword, PASSWORD_CHANGE_TIMEOUT_MS } from '../../../src/core/auth/account-api';
import { ApiError } from '../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient } from '../../../src/core/http/http-client';
import { createAccessTokenStore } from '../../../src/core/session/access-token-store';
import { createCrossTabLock } from '../../../src/core/session/cross-tab-lock';
import { createPendingLogoutFlag } from '../../../src/core/session/pending-logout';
import { createSessionController } from '../../../src/core/session/session-controller';
import type { SessionEvent } from '../../../src/core/session/session-channel';
import { buildMe, fakeAccessToken } from '../../builders/me-response';
import { createFakeSession } from '../../helpers/fake-session';

const CHANGE = { currentPassword: 'old pass phrase', newPassword: 'a new long pass phrase' };
const RESET = { token: 'fake-setup-token', newPassword: 'a new long pass phrase' };
const OTHER_USER_ID = '665f1c2a9b1e8a00dddddddd';

/** A promise the test settles by hand. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** A channel that records what this tab posts. */
function recordingChannel(posted: SessionEvent[]) {
  return () => ({
    post: (event: SessionEvent) => {
      posted.push(event);
    },
    subscribe: () => () => undefined,
    close: () => undefined,
  });
}

describe('session controller: password change', () => {
  it('releases an account that had to change its password by loading it again', async () => {
    const session = createFakeSession({ me: buildMe({ mustChangePassword: true }) });
    await session.controller.restore();

    await session.controller.changePassword(CHANGE);

    const state = session.controller.getState();
    expect(state.status === 'authenticated' && state.me.mustChangePassword).toBe(false);
    expect(session.changePassword).toHaveBeenCalledWith(CHANGE);
  });

  it('renews the session with the returned token in the same generation', async () => {
    const session = createFakeSession({ me: buildMe() });
    await session.controller.restore();
    const before = session.tokenStore.get();
    const generation = session.tokenStore.generation();

    await session.controller.changePassword(CHANGE);

    expect(session.tokenStore.get()).not.toBe(before);
    expect(session.tokenStore.generation()).toBe(generation);
  });

  it('tells the other tabs the shared cookie changed', async () => {
    const posted: SessionEvent[] = [];
    const session = createFakeSession({ me: buildMe(), openChannel: recordingChannel(posted) });
    session.controller.start();
    await session.controller.restore();

    await session.controller.changePassword(CHANGE);

    expect(posted).toEqual(['signedIn']);
  });

  it('clears an unconfirmed logout left by another tab, which would revoke the new session', async () => {
    const pendingLogout = createPendingLogoutFlag(null);
    const session = createFakeSession({ me: buildMe(), pendingLogout });
    await session.controller.restore();
    pendingLogout.set();

    await session.controller.changePassword(CHANGE);

    expect(pendingLogout.isSet()).toBe(false);
  });

  it('rejects with the API error and keeps the session as it was', async () => {
    const failure = new ApiError({ status: 400, code: 'CURRENT_PASSWORD_INCORRECT' });
    const me = buildMe({ mustChangePassword: true });
    const session = createFakeSession({ me, changePassword: () => Promise.reject(failure) });
    await session.controller.restore();
    const token = session.tokenStore.get();

    await expect(session.controller.changePassword(CHANGE)).rejects.toBe(failure);

    expect(session.controller.getState()).toEqual({ status: 'authenticated', me });
    expect(session.tokenStore.get()).toBe(token);
  });

  it('rejects as UNAUTHENTICATED without calling the API when there is no session', async () => {
    const session = createFakeSession();
    await session.controller.restore();

    await expect(session.controller.changePassword(CHANGE)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });

    expect(session.changePassword).not.toHaveBeenCalled();
  });

  it('drops the token when the user signed out while the change was in flight', async () => {
    const pending = deferred<AccessTokenResponse>();
    const me = buildMe();
    const session = createFakeSession({ me, changePassword: () => pending.promise });
    await session.controller.restore();
    const change = session.controller.changePassword(CHANGE);

    await session.controller.signOut();
    pending.resolve({ accessToken: fakeAccessToken(me.id), expiresIn: 900 });
    await change;

    expect(session.tokenStore.get()).toBeNull();
    expect(session.controller.getState()).toMatchObject({ status: 'anonymous', reason: 'signedOut' });
  });

  it('never stores a returned token of another account', async () => {
    const me = buildMe();
    const session = createFakeSession({
      me,
      changePassword: () => Promise.resolve({ accessToken: fakeAccessToken(OTHER_USER_ID), expiresIn: 900 }),
    });
    await session.controller.restore();
    const token = session.tokenStore.get();

    await session.controller.changePassword(CHANGE);

    expect(session.tokenStore.get()).toBe(token);
    expect(session.controller.getState()).toEqual({ status: 'authenticated', me });
  });
});

describe('session controller: password reset with a link', () => {
  it('sets the password without starting a session', async () => {
    const session = createFakeSession();
    await session.controller.restore();

    await session.controller.resetPassword(RESET);

    expect(session.resetPassword).toHaveBeenCalledWith(RESET);
    expect(session.controller.getState()).toEqual({ status: 'anonymous', reason: 'noSession' });
    expect(session.logout).not.toHaveBeenCalled();
  });

  it('ends the session this tab had, so the user signs in with the new password', async () => {
    const session = createFakeSession({ me: buildMe() });
    await session.controller.restore();

    await session.controller.resetPassword(RESET);

    expect(session.controller.getState()).toMatchObject({ status: 'anonymous', reason: 'signedOut' });
    expect(session.tokenStore.get()).toBeNull();
    expect(session.logout).toHaveBeenCalledOnce();
  });

  it('keeps the session of this tab when the link is rejected', async () => {
    const failure = new ApiError({ status: 400, code: 'PASSWORD_SETUP_TOKEN_INVALID' });
    const me = buildMe();
    const session = createFakeSession({ me, resetPassword: () => Promise.reject(failure) });
    await session.controller.restore();

    await expect(session.controller.resetPassword(RESET)).rejects.toBe(failure);

    expect(session.controller.getState()).toEqual({ status: 'authenticated', me });
  });
});

describe('session controller: unconfirmed logout shared by the tabs', () => {
  it('makes a new tab retry the logout instead of restoring from the cookie', async () => {
    const storage = window.localStorage;
    const first = createFakeSession({
      me: buildMe(),
      logout: () => Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
      pendingLogout: createPendingLogoutFlag(storage),
    });
    await first.controller.restore();
    await first.controller.signOut();
    const newTab = createFakeSession({ me: buildMe(), pendingLogout: createPendingLogoutFlag(storage) });

    await newTab.controller.restore();

    expect(newTab.refresh).not.toHaveBeenCalled();
    expect(newTab.logout).toHaveBeenCalledOnce();
    expect(newTab.controller.getState()).toMatchObject({ status: 'anonymous', reason: 'signedOut' });
    expect(storage.getItem('pendingLogout')).toBeNull();
    storage.clear();
  });
});

describe('session controller: password change under the refresh lock', () => {
  const me = buildMe();

  /** A controller with a real in-tab lock, whose `GET /me` and change the test controls. */
  function lockedController(changePassword: () => Promise<AccessTokenResponse>, loadMe = () => Promise.resolve(me)) {
    const tokenStore = createAccessTokenStore();
    const lock = createCrossTabLock('test-session-refresh', undefined);
    const refreshSession = vi.fn(() => lock.run(() => Promise.resolve<string | null>(fakeAccessToken(me.id))));
    const controller = createSessionController({
      authApi: { login: vi.fn(), logout: vi.fn(() => Promise.resolve()), resetPassword: vi.fn() },
      refreshSession,
      loadMe: vi.fn(loadMe),
      changePassword: vi.fn(changePassword),
      runExclusive: (task) => lock.run(task),
      tokenStore,
      openChannel: () => undefined,
      pendingLogout: createPendingLogoutFlag(null),
    });
    return { controller, lock, refreshSession, tokenStore };
  }

  it('keeps a refresh asked for during the change waiting until the change answered', async () => {
    const pending = deferred<AccessTokenResponse>();
    const order: string[] = [];
    const { controller, lock } = lockedController(() => {
      order.push('change sent');
      return pending.promise.then((response) => {
        order.push('change answered');
        return response;
      });
    });
    await controller.restore();
    const change = controller.changePassword(CHANGE);
    await Promise.resolve();

    const refresh = lock.run(() => {
      order.push('refresh');
      return Promise.resolve();
    });
    pending.resolve({ accessToken: fakeAccessToken(me.id), expiresIn: 900 });
    await Promise.all([change, refresh]);

    expect(order).toEqual(['change sent', 'change answered', 'refresh']);
  });

  it('waits for a refresh in flight before sending the change', async () => {
    const order: string[] = [];
    const { controller, lock } = lockedController(() => {
      order.push('change sent');
      return Promise.resolve({ accessToken: fakeAccessToken(me.id), expiresIn: 900 });
    });
    await controller.restore();
    const finishRefresh = deferred<undefined>();
    const refresh = lock.run(() => {
      order.push('refresh started');
      return finishRefresh.promise.then(() => {
        order.push('refresh answered');
      });
    });

    const change = controller.changePassword(CHANGE);
    await Promise.resolve();
    finishRefresh.resolve(undefined);
    await Promise.all([change, refresh]);

    expect(order).toEqual(['refresh started', 'refresh answered', 'change sent']);
  });

  it('renews an expired access token outside the lock and sends the change once more', async () => {
    const unauthenticated = new ApiError({ status: 401, code: 'UNAUTHENTICATED' });
    const responses = [
      () => Promise.reject(unauthenticated),
      () => Promise.resolve({ accessToken: fakeAccessToken(me.id), expiresIn: 900 }),
    ];
    let calls = 0;
    let loads = 0;
    const { controller } = lockedController(
      () => {
        const next = responses[calls++];
        return next === undefined ? Promise.reject(new Error('Unexpected call.')) : next();
      },
      () => {
        loads++;
        return Promise.resolve(me);
      },
    );
    await controller.restore();
    const loadsBefore = loads;

    await controller.changePassword(CHANGE);

    expect(calls).toBe(2);
    // One `GET /me` renews the token between the attempts, one loads the account after the change.
    expect(loads - loadsBefore).toBe(2);
    expect(controller.getState().status).toBe('authenticated');
  });

  it('gives up after a second 401 without waiting for the lock forever', async () => {
    const unauthenticated = new ApiError({ status: 401, code: 'UNAUTHENTICATED' });
    const { controller } = lockedController(() => Promise.reject(unauthenticated));
    await controller.restore();

    await expect(controller.changePassword(CHANGE)).rejects.toBe(unauthenticated);
  });
});

describe('session controller: a hung password change', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('releases the refresh lock after the timeout, so a refresh asked for meanwhile runs', async () => {
    vi.useFakeTimers();
    const me = buildMe();
    const put = vi.fn(
      (_path: string, options?: BodyRequestOptions) =>
        new Promise<unknown>((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted.', 'AbortError'));
          });
        }),
    );
    const client: HttpClient = { get: vi.fn(), post: vi.fn(), put, patch: vi.fn(), delete: vi.fn() };
    const lock = createCrossTabLock('test-hung-change', undefined);
    const controller = createSessionController({
      authApi: { login: vi.fn(), logout: vi.fn(() => Promise.resolve()), resetPassword: vi.fn() },
      refreshSession: () => Promise.resolve(fakeAccessToken(me.id)),
      loadMe: () => Promise.resolve(me),
      changePassword: (body) => changePassword(client, body),
      runExclusive: (task) => lock.run(task),
      tokenStore: createAccessTokenStore(),
      openChannel: () => undefined,
      pendingLogout: createPendingLogoutFlag(null),
    });
    await controller.restore();
    const change = controller.changePassword(CHANGE).catch((caught: unknown) => caught);
    await vi.advanceTimersByTimeAsync(0);
    const refreshRan = vi.fn();
    const refresh = lock.run(() => {
      refreshRan();
      return Promise.resolve();
    });
    await vi.advanceTimersByTimeAsync(PASSWORD_CHANGE_TIMEOUT_MS - 1);
    expect(refreshRan).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await refresh;

    expect(refreshRan).toHaveBeenCalledOnce();
    expect(await change).toMatchObject({ code: 'NETWORK_ERROR' });
    expect(controller.getState().status).toBe('authenticated');
  });
});
