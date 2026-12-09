import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCrossTabLock, type LockRequester } from '../../../src/core/session/cross-tab-lock';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Fake Web Locks: records the names it was asked for and runs each callback right away. */
function fakeLocks(): { locks: LockRequester; names: string[] } {
  const names: string[] = [];
  return {
    names,
    locks: {
      request: (name, callback) => {
        names.push(name);
        return callback();
      },
    },
  };
}

describe('createCrossTabLock', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs the task under the Web Lock with its name', async () => {
    const fake = fakeLocks();
    const lock = createCrossTabLock('session-refresh', fake.locks);

    const result = await lock.run(() => Promise.resolve('token'));

    expect(result).toBe('token');
    expect(fake.names).toEqual(['session-refresh']);
  });

  it('rejects like the task under the Web Lock', async () => {
    const fake = fakeLocks();
    const failure = new Error('refresh failed');
    const lock = createCrossTabLock('session-refresh', fake.locks);

    const error = await lock.run(() => Promise.reject(failure)).catch((reason: unknown) => reason);

    expect(error).toBe(failure);
  });

  it('uses navigator.locks when the browser has it', async () => {
    const request = vi.fn((_name: string, callback: () => Promise<string>) => callback());
    vi.stubGlobal('navigator', { locks: { request } });
    const lock = createCrossTabLock('session-refresh');

    const result = await lock.run(() => Promise.resolve('token'));

    expect(result).toBe('token');
    expect(request).toHaveBeenCalledWith('session-refresh', expect.any(Function));
  });

  it('falls back to an in-tab queue when the browser has no Web Locks', async () => {
    vi.stubGlobal('navigator', {});
    const first = deferred<string>();
    const lock = createCrossTabLock('session-refresh');
    const second = vi.fn(() => Promise.resolve('second'));

    const firstResult = lock.run(() => first.promise);
    const secondResult = lock.run(second);
    await Promise.resolve();
    const startedEarly = second.mock.calls.length;
    first.resolve('first');

    expect(startedEarly).toBe(0);
    expect(await Promise.all([firstResult, secondResult])).toEqual(['first', 'second']);
  });

  it('runs the next queued task after a failed one in the fallback', async () => {
    vi.stubGlobal('navigator', {});
    const lock = createCrossTabLock('session-refresh');
    const first = deferred<string>();

    const failed = lock.run(() => first.promise).catch((reason: unknown) => reason);
    const next = lock.run(() => Promise.resolve('next'));
    first.reject(new Error('refresh failed'));

    expect(await failed).toMatchObject({ message: 'refresh failed' });
    expect(await next).toBe('next');
  });
});
