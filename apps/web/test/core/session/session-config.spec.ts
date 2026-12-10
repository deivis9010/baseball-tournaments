import { AUTH_PATHS } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import type { AuthApi } from '../../../src/core/auth/auth-api';
import { ApiError } from '../../../src/core/http/api-error';
import { type CrossTabLock, createCrossTabLock } from '../../../src/core/session/cross-tab-lock';
import { createSessionConfig } from '../../../src/core/session/session-config';

const NEW_TOKEN = 'fake-new-token';

/** Fake lock that counts how many tasks ran under it. */
function countingLock(): { lock: CrossTabLock; runs: () => number } {
  let runs = 0;
  return {
    runs: () => runs,
    lock: {
      run: (task) => {
        runs++;
        return task();
      },
    },
  };
}

function authApiWith(refresh: AuthApi['refresh']): Pick<AuthApi, 'refresh'> {
  return { refresh };
}

describe('createSessionConfig', () => {
  it('returns the refreshed access token, under the lock', async () => {
    const fake = countingLock();
    const config = createSessionConfig({
      onExpired: vi.fn(),
      authApi: authApiWith(() => Promise.resolve({ accessToken: NEW_TOKEN, expiresIn: 900 })),
      lock: fake.lock,
    });

    const token = await config.refreshSession();

    expect(token).toBe(NEW_TOKEN);
    expect(fake.runs()).toBe(1);
  });

  it('returns null when the refresh finds no session', async () => {
    const config = createSessionConfig({
      onExpired: vi.fn(),
      authApi: authApiWith(() => Promise.resolve(null)),
      lock: countingLock().lock,
    });

    const token = await config.refreshSession();

    expect(token).toBeNull();
  });

  it('rejects with the refresh error when the session state is unknown', async () => {
    const failure = new ApiError({ status: 0, code: 'NETWORK_ERROR' });
    const config = createSessionConfig({
      onExpired: vi.fn(),
      authApi: authApiWith(() => Promise.reject(failure)),
      lock: countingLock().lock,
    });

    const error = await config.refreshSession().catch((reason: unknown) => reason);

    expect(error).toBe(failure);
  });

  it('works with the default lock when the browser has no Web Locks', async () => {
    const config = createSessionConfig({
      onExpired: vi.fn(),
      authApi: authApiWith(() => Promise.resolve({ accessToken: NEW_TOKEN, expiresIn: 900 })),
    });

    const token = await config.refreshSession();

    expect(token).toBe(NEW_TOKEN);
  });

  it('returns null when the refreshed token belongs to another account', async () => {
    const config = createSessionConfig({
      onExpired: vi.fn(),
      authApi: authApiWith(() => Promise.resolve({ accessToken: NEW_TOKEN, expiresIn: 900 })),
      lock: countingLock().lock,
      isCurrentIdentity: (token) => token !== NEW_TOKEN,
    });

    const token = await config.refreshSession();

    expect(token).toBeNull();
  });

  it('skips the identity check only when the caller accepts an identity change', async () => {
    const isCurrentIdentity = vi.fn(() => false);
    const config = createSessionConfig({
      onExpired: vi.fn(),
      authApi: authApiWith(() => Promise.resolve({ accessToken: NEW_TOKEN, expiresIn: 900 })),
      lock: countingLock().lock,
      isCurrentIdentity,
    });

    const token = await config.refreshSession({ acceptIdentityChange: true });

    expect(token).toBe(NEW_TOKEN);
    expect(isCurrentIdentity).not.toHaveBeenCalled();
  });

  it('returns the token when it belongs to the current account', async () => {
    const isCurrentIdentity = vi.fn(() => true);
    const config = createSessionConfig({
      onExpired: vi.fn(),
      authApi: authApiWith(() => Promise.resolve({ accessToken: NEW_TOKEN, expiresIn: 900 })),
      lock: countingLock().lock,
      isCurrentIdentity,
    });

    const token = await config.refreshSession();

    expect(token).toBe(NEW_TOKEN);
    expect(isCurrentIdentity).toHaveBeenCalledWith(NEW_TOKEN);
  });

  it('calls the injected hook when the session expires', () => {
    const onExpired = vi.fn<() => void>();
    const config = createSessionConfig({ onExpired, authApi: authApiWith(() => Promise.resolve(null)) });

    config.onSessionExpired();

    expect(onExpired).toHaveBeenCalledOnce();
  });

  it.each(Object.values(AUTH_PATHS))('treats %s as a session endpoint', (path) => {
    const config = createSessionConfig({ onExpired: vi.fn(), authApi: authApiWith(() => Promise.resolve(null)) });

    const isAuth = config.isAuthRequest(path);

    expect(isAuth).toBe(true);
  });

  it.each(['/teams', '/me', '/auth/refresh/extra'])('does not treat %s as a session endpoint', (path) => {
    const config = createSessionConfig({ onExpired: vi.fn(), authApi: authApiWith(() => Promise.resolve(null)) });

    const isAuth = config.isAuthRequest(path);

    expect(isAuth).toBe(false);
  });
});

describe('createSessionConfig runExclusive', () => {
  it('runs the task under the same lock as the refreshes', async () => {
    const fake = countingLock();
    const config = createSessionConfig({ onExpired: vi.fn(), authApi: authApiWith(vi.fn()), lock: fake.lock });

    const result = await config.runExclusive(() => Promise.resolve('done'));

    expect(result).toBe('done');
    expect(fake.runs()).toBe(1);
  });

  it('makes a refresh asked for meanwhile wait until the task ends', async () => {
    const order: string[] = [];
    let finishTask: () => void = () => undefined;
    const config = createSessionConfig({
      onExpired: vi.fn(),
      authApi: authApiWith(() => {
        order.push('refresh');
        return Promise.resolve({ accessToken: NEW_TOKEN, expiresIn: 900 });
      }),
      lock: createCrossTabLock('test-lock', undefined),
    });
    const task = config.runExclusive(
      () =>
        new Promise<void>((resolve) => {
          order.push('task started');
          finishTask = () => {
            order.push('task ended');
            resolve();
          };
        }),
    );
    const refresh = config.refreshSession();
    await Promise.resolve();
    await Promise.resolve();

    finishTask();
    await Promise.all([task, refresh]);

    expect(order).toEqual(['task started', 'task ended', 'refresh']);
  });
});
