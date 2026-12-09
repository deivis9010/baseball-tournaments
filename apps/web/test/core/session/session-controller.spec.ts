import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { createAccessTokenStore } from '../../../src/core/session/access-token-store';
import { createPendingLogoutFlag } from '../../../src/core/session/pending-logout';
import { createSessionController } from '../../../src/core/session/session-controller';
import { buildMe, fakeAccessToken } from '../../builders/me-response';
import { createChannelHub, createFakeSession } from '../../helpers/fake-session';

const CREDENTIALS = { email: 'scorer@example.test', password: 'not-a-real-password' };
const OTHER_USER_ID = '665f1c2a9b1e8a00aaaaaaaa';

/** Lets pending promise callbacks run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}

describe('createSessionController', () => {
  it('starts in the unknown state', () => {
    const { controller } = createFakeSession();

    const state = controller.getState();

    expect(state).toEqual({ status: 'unknown' });
  });

  it('restores an existing session at boot and loads the account', async () => {
    const me = buildMe();
    const { controller, tokenStore } = createFakeSession({ me });

    await controller.restore();

    expect(controller.getState()).toEqual({ status: 'authenticated', me });
    expect(tokenStore.get()).not.toBeNull();
  });

  it('starts a new token generation for a restored session', async () => {
    const { controller, tokenStore } = createFakeSession({ me: buildMe() });
    const before = tokenStore.generation();

    await controller.restore();

    expect(tokenStore.generation()).not.toBe(before);
  });

  it('is anonymous when the boot refresh finds no session', async () => {
    const { controller } = createFakeSession();

    await controller.restore();

    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'noSession' });
  });

  it('is unavailable, not anonymous, when the boot refresh cannot reach the API', async () => {
    const failure = new ApiError({ status: 0, code: 'NETWORK_ERROR' });
    const { controller } = createFakeSession({ refresh: () => Promise.reject(failure) });

    await controller.restore();

    expect(controller.getState()).toEqual({ status: 'unavailable', error: failure });
  });

  it('is unavailable when the boot refresh times out', async () => {
    const { controller } = createFakeSession({
      refresh: () => Promise.reject(new DOMException('Timed out.', 'TimeoutError')),
    });

    await controller.restore();

    expect(controller.getState().status).toBe('unavailable');
  });

  it('is anonymous when the boot refresh fails for another reason', async () => {
    const { controller } = createFakeSession({
      refresh: () => Promise.reject(new ApiError({ status: 403, code: 'CSRF_CHECK_FAILED' })),
    });

    await controller.restore();

    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'noSession' });
  });

  it('is unavailable when the account cannot be loaded for lack of connection', async () => {
    const tokenStore = createAccessTokenStore();
    const controller = createSessionController({
      authApi: { login: vi.fn(), logout: vi.fn(), resetPassword: vi.fn() },
      changePassword: vi.fn(),
      refreshSession: () => Promise.resolve('fake-token'),
      loadMe: () => Promise.reject(new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE' })),
      tokenStore,
      openChannel: () => undefined,
    });

    await controller.restore();

    expect(controller.getState().status).toBe('unavailable');
  });

  it('is anonymous and forgets the token when the account cannot be loaded', async () => {
    const tokenStore = createAccessTokenStore();
    const controller = createSessionController({
      authApi: { login: vi.fn(), logout: vi.fn(), resetPassword: vi.fn() },
      changePassword: vi.fn(),
      refreshSession: () => Promise.resolve('fake-token'),
      loadMe: () => Promise.reject(new ApiError({ status: 200, code: 'UNEXPECTED_RESPONSE' })),
      tokenStore,
      openChannel: () => undefined,
    });

    await controller.restore();

    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'noSession' });
    expect(tokenStore.get()).toBeNull();
  });

  it('restores only once however many times it starts', () => {
    const refresh = vi.fn(() => Promise.resolve(null));
    const { controller } = createFakeSession({ refresh });

    controller.start();
    controller.stop();
    controller.start();

    expect(refresh).toHaveBeenCalledOnce();
  });

  it('signs in with start (a new generation), then loads the account', async () => {
    const me = buildMe();
    const { controller, tokenStore, login } = createFakeSession({ signInAs: me });
    await controller.restore();
    const start = vi.spyOn(tokenStore, 'start');
    const set = vi.spyOn(tokenStore, 'set');

    await controller.signIn(CREDENTIALS);

    expect(login).toHaveBeenCalledWith(CREDENTIALS);
    expect(start).toHaveBeenCalledOnce();
    expect(set).not.toHaveBeenCalled();
    expect(controller.getState()).toEqual({ status: 'authenticated', me });
  });

  it('rejects with the login error and stays anonymous', async () => {
    const failure = new ApiError({ status: 401, code: 'INVALID_CREDENTIALS' });
    const { controller } = createFakeSession({ login: () => Promise.reject(failure) });
    await controller.restore();

    const error = await controller.signIn(CREDENTIALS).catch((reason: unknown) => reason);

    expect(error).toBe(failure);
    expect(controller.getState().status).toBe('anonymous');
  });

  it('forgets the new token when the account cannot be loaded after signing in', async () => {
    const failure = new ApiError({ status: 0, code: 'NETWORK_ERROR' });
    const tokenStore = createAccessTokenStore();
    const controller = createSessionController({
      authApi: {
        login: () => Promise.resolve({ accessToken: 'fake-token', expiresIn: 900 }),
        logout: vi.fn(),
        resetPassword: vi.fn(),
      },
      changePassword: vi.fn(),
      refreshSession: () => Promise.resolve(null),
      loadMe: () => Promise.reject(failure),
      tokenStore,
      openChannel: () => undefined,
    });
    await controller.restore();

    const error = await controller.signIn(CREDENTIALS).catch((reason: unknown) => reason);

    expect(error).toBe(failure);
    expect(tokenStore.get()).toBeNull();
    expect(controller.getState().status).toBe('anonymous');
  });

  it('drops a late boot result when the user signed in meanwhile', async () => {
    let finishBoot: (token: string | null) => void = () => undefined;
    const me = buildMe();
    const { controller } = createFakeSession({
      signInAs: me,
      refresh: () =>
        new Promise((resolve) => {
          finishBoot = resolve;
        }),
    });
    const boot = controller.restore();

    await controller.signIn(CREDENTIALS);
    finishBoot(null);
    await boot;

    expect(controller.getState()).toEqual({ status: 'authenticated', me });
  });

  it('signs out: logout, token cleared, anonymous', async () => {
    const { controller, tokenStore, logout } = createFakeSession({ me: buildMe() });
    await controller.restore();

    await controller.signOut();

    expect(logout).toHaveBeenCalledOnce();
    expect(tokenStore.get()).toBeNull();
    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it.each([
    ['no response', new ApiError({ status: 0, code: 'NETWORK_ERROR' })],
    ['a 403', new ApiError({ status: 403, code: 'CSRF_CHECK_FAILED' })],
    ['a 500', new ApiError({ status: 500, code: 'INTERNAL_ERROR' })],
  ])('signs out here anyway when the logout fails with %s, and remembers it', async (_label, failure) => {
    const hub = createChannelHub();
    const { controller, tokenStore, pendingLogout } = createFakeSession({
      me: buildMe(),
      logout: () => Promise.reject(failure),
      openChannel: hub.open,
    });
    const other = createFakeSession({ me: buildMe(), openChannel: hub.open });
    controller.start();
    other.controller.start();
    await flush();

    await controller.signOut();

    const state = controller.getState();
    expect(tokenStore.get()).toBeNull();
    expect(state.status === 'anonymous' && state.reason).toBe('signedOut');
    expect(state.status === 'anonymous' ? state.signOutError?.code : undefined).toBe('LOGOUT_UNCONFIRMED');
    expect(pendingLogout.isSet()).toBe(true);
    expect(other.controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it('clears a pending logout when the logout succeeds', async () => {
    const { controller, pendingLogout } = createFakeSession({ me: buildMe() });
    pendingLogout.set();

    await controller.signOut();

    expect(pendingLogout.isSet()).toBe(false);
    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it('retries a pending logout at boot instead of restoring the session', async () => {
    const { controller, pendingLogout, refresh, logout, tokenStore } = createFakeSession({ me: buildMe() });
    pendingLogout.set();

    await controller.restore();

    expect(logout).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();
    expect(pendingLogout.isSet()).toBe(false);
    expect(tokenStore.get()).toBeNull();
    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it('keeps the pending logout and stays anonymous when the retry at boot fails', async () => {
    const { controller, pendingLogout, refresh } = createFakeSession({
      me: buildMe(),
      logout: () => Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
    });
    pendingLogout.set();

    await controller.restore();

    expect(refresh).not.toHaveBeenCalled();
    expect(pendingLogout.isSet()).toBe(true);
    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
  });

  it('forgets a pending logout after a new sign in', async () => {
    const { controller, pendingLogout } = createFakeSession({ signInAs: buildMe() });
    pendingLogout.set();
    await controller.restore();

    await controller.signIn(CREDENTIALS);

    expect(pendingLogout.isSet()).toBe(false);
    expect(controller.getState().status).toBe('authenticated');
  });

  it('turns anonymous with the expired reason when the HTTP client reports an expiry', async () => {
    const { controller } = createFakeSession({ me: buildMe() });
    await controller.restore();

    controller.handleExpired();

    expect(controller.getState()).toEqual({ status: 'anonymous', reason: 'expired' });
  });

  it('notifies its subscribers on every change until they unsubscribe', async () => {
    const { controller } = createFakeSession();
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);

    await controller.restore();
    unsubscribe();
    controller.handleExpired();

    expect(listener).toHaveBeenCalledTimes(2);
  });

  describe('identity of a refreshed token', () => {
    it('accepts any token while no account is loaded (boot)', () => {
      const { controller } = createFakeSession();

      const accepted = controller.isCurrentIdentity('opaque-token');

      expect(accepted).toBe(true);
    });

    it('accepts a token of the signed-in account', async () => {
      const me = buildMe();
      const { controller } = createFakeSession({ me });
      await controller.restore();

      const accepted = controller.isCurrentIdentity(fakeAccessToken(me.id));

      expect(accepted).toBe(true);
    });

    it.each([
      ['another account', fakeAccessToken(OTHER_USER_ID)],
      ['an unreadable token', 'opaque-token'],
    ])('rejects %s', async (_label, token) => {
      const { controller } = createFakeSession({ me: buildMe() });
      await controller.restore();

      const accepted = controller.isCurrentIdentity(token);

      expect(accepted).toBe(false);
    });
  });

  describe('across tabs', () => {
    it('tells the other tabs about a sign out, and they forget their token', async () => {
      const hub = createChannelHub();
      const me = buildMe();
      const first = createFakeSession({ me, openChannel: hub.open });
      const second = createFakeSession({ me, openChannel: hub.open });
      first.controller.start();
      second.controller.start();
      await flush();

      await first.controller.signOut();

      expect(second.tokenStore.get()).toBeNull();
      expect(second.controller.getState()).toEqual({ status: 'anonymous', reason: 'signedOut' });
    });

    it('makes the other tabs drop their token and restore the account that signed in', async () => {
      const hub = createChannelHub();
      const previous = buildMe();
      const next = buildMe({ id: OTHER_USER_ID, email: 'board@example.test' });
      // The refresh cookie is shared: once the first tab signs in, a refresh returns the new account.
      let cookieAccount = previous;
      const first = createFakeSession({ signInAs: next, openChannel: hub.open });
      const secondStore = createAccessTokenStore();
      const second = createSessionController({
        authApi: { login: vi.fn(), logout: vi.fn(), resetPassword: vi.fn() },
        changePassword: vi.fn(),
        refreshSession: () => Promise.resolve(fakeAccessToken(cookieAccount.id)),
        loadMe: () => Promise.resolve(secondStore.get() === fakeAccessToken(next.id) ? next : previous),
        tokenStore: secondStore,
        openChannel: hub.open,
      });
      first.controller.start();
      second.start();
      await flush();
      const clear = vi.spyOn(secondStore, 'clear');

      cookieAccount = next;
      await first.controller.signIn(CREDENTIALS);
      await flush();

      expect(clear).toHaveBeenCalled();
      expect(secondStore.get()).toBe(fakeAccessToken(next.id));
      expect(second.getState()).toEqual({ status: 'authenticated', me: next });
    });

    it('keeps the protected UI while another tab signs in with the same account', async () => {
      const hub = createChannelHub();
      const me = buildMe();
      const first = createFakeSession({ signInAs: me, openChannel: hub.open });
      const second = createFakeSession({ me, openChannel: hub.open });
      first.controller.start();
      second.controller.start();
      await flush();
      const statuses: string[] = [];
      second.controller.subscribe(() => statuses.push(second.controller.getState().status));

      await first.controller.signIn(CREDENTIALS);
      await flush();

      expect(statuses).not.toContain('unknown');
      expect(second.controller.getState()).toEqual({ status: 'authenticated', me });
      expect(second.tokenStore.get()).toBe(fakeAccessToken(me.id));
    });

    it('leaves the authenticated state while loading another account that signed in elsewhere', async () => {
      const hub = createChannelHub();
      const previous = buildMe();
      const next = buildMe({ id: OTHER_USER_ID, email: 'board@example.test' });
      let cookieAccount = previous;
      const first = createFakeSession({ signInAs: next, openChannel: hub.open });
      const secondStore = createAccessTokenStore();
      const second = createSessionController({
        authApi: { login: vi.fn(), logout: vi.fn(), resetPassword: vi.fn() },
        changePassword: vi.fn(),
        refreshSession: () => Promise.resolve(fakeAccessToken(cookieAccount.id)),
        loadMe: () => Promise.resolve(secondStore.get() === fakeAccessToken(next.id) ? next : previous),
        tokenStore: secondStore,
        openChannel: hub.open,
        pendingLogout: createPendingLogoutFlag(null),
      });
      first.controller.start();
      second.start();
      await flush();
      const statuses: string[] = [];
      second.subscribe(() => statuses.push(second.getState().status));

      cookieAccount = next;
      await first.controller.signIn(CREDENTIALS);
      await flush();

      expect(statuses).toEqual(['unknown', 'authenticated']);
      expect(second.getState()).toEqual({ status: 'authenticated', me: next });
    });

    it('accepts no client refresh token while the account is unknown after another tab signed in', async () => {
      const hub = createChannelHub();
      const me = buildMe();
      const first = createFakeSession({ signInAs: me, openChannel: hub.open });
      let reachable = true;
      const second = createFakeSession({
        me,
        openChannel: hub.open,
        refresh: () =>
          reachable
            ? Promise.resolve(fakeAccessToken(me.id))
            : Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
      });
      first.controller.start();
      second.controller.start();
      await flush();
      const generation = second.tokenStore.generation();

      reachable = false;
      await first.controller.signIn(CREDENTIALS);
      await flush();

      expect(second.controller.getState().status).toBe('unavailable');
      expect(second.controller.isCurrentIdentity(fakeAccessToken(me.id))).toBe(false);
      expect(second.tokenStore.generation()).toBeGreaterThan(generation + 1);
    });

    it('accepts client refresh tokens again once the account is known', async () => {
      const hub = createChannelHub();
      const me = buildMe();
      const first = createFakeSession({ signInAs: me, openChannel: hub.open });
      const second = createFakeSession({ me, openChannel: hub.open });
      first.controller.start();
      second.controller.start();
      await flush();

      await first.controller.signIn(CREDENTIALS);
      await flush();

      expect(second.controller.isCurrentIdentity(fakeAccessToken(me.id))).toBe(true);
    });

    it('stops hearing the other tabs after stop', async () => {
      const hub = createChannelHub();
      const first = createFakeSession({ me: buildMe(), openChannel: hub.open });
      const second = createFakeSession({ me: buildMe(), openChannel: hub.open });
      first.controller.start();
      second.controller.start();
      await flush();

      second.controller.stop();
      await first.controller.signOut();

      expect(second.controller.getState().status).toBe('authenticated');
    });
  });
});
