import { describe, expect, it, vi } from 'vitest';

import { createRefreshCoordinator } from '../../../src/core/session/refresh-coordinator';

interface Deferred {
  promise: Promise<string | null>;
  resolve: (value: string | null) => void;
  reject: (reason: unknown) => void;
}

function deferred(): Deferred {
  let resolve: (value: string | null) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<string | null>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createRefreshCoordinator', () => {
  it('shares one refresh among concurrent calls', async () => {
    const pending = deferred();
    const refresh = vi.fn(() => pending.promise);
    const coordinator = createRefreshCoordinator(refresh);

    const first = coordinator.refresh();
    const second = coordinator.refresh();
    pending.resolve('token-1');

    expect(await Promise.all([first, second])).toEqual(['token-1', 'token-1']);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('starts a new refresh after the previous one settled', async () => {
    const refresh = vi.fn().mockResolvedValueOnce('token-1').mockResolvedValueOnce('token-2');
    const coordinator = createRefreshCoordinator(refresh as () => Promise<string | null>);

    const first = await coordinator.refresh();
    const second = await coordinator.refresh();

    expect([first, second]).toEqual(['token-1', 'token-2']);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('rejects every shared caller with the reason of the refresh', async () => {
    const pending = deferred();
    const failure = new Error('refresh failed');
    const coordinator = createRefreshCoordinator(() => pending.promise);

    const first = coordinator.refresh().catch((error: unknown) => error);
    const second = coordinator.refresh().catch((error: unknown) => error);
    pending.reject(failure);

    expect(await Promise.all([first, second])).toEqual([failure, failure]);
  });

  it('starts a new refresh after a rejected one', async () => {
    const refresh = vi.fn().mockRejectedValueOnce(new Error('refresh failed')).mockResolvedValueOnce('token-2');
    const coordinator = createRefreshCoordinator(refresh as () => Promise<string | null>);

    const first = await coordinator.refresh().catch(() => 'rejected');
    const second = await coordinator.refresh();

    expect([first, second]).toEqual(['rejected', 'token-2']);
  });

  it('rejects with an Error when the refresh throws something that is not an Error', async () => {
    const coordinator = createRefreshCoordinator(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- the case under test.
      throw 'not an error';
    });

    const error = await coordinator.refresh().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
  });

  it('rejects and frees the slot when the refresh throws synchronously', async () => {
    const refresh = vi
      .fn<() => Promise<string | null>>()
      .mockImplementationOnce(() => {
        throw new Error('bug');
      })
      .mockResolvedValueOnce('token-2');
    const coordinator = createRefreshCoordinator(refresh);

    const first = await coordinator.refresh().catch((error: unknown) => error);
    const second = await coordinator.refresh();

    expect(first).toMatchObject({ message: 'bug' });
    expect(second).toBe('token-2');
  });

  it('shares one refresh among concurrent calls of the same generation', async () => {
    const pending = deferred();
    const refresh = vi.fn(() => pending.promise);
    const coordinator = createRefreshCoordinator(refresh);

    const first = coordinator.refresh(1);
    const second = coordinator.refresh(1);
    pending.resolve('token-1');

    expect(await Promise.all([first, second])).toEqual(['token-1', 'token-1']);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('starts its own refresh for a call of another generation', async () => {
    const older = deferred();
    const newer = deferred();
    const refresh = vi
      .fn<() => Promise<string | null>>()
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    const coordinator = createRefreshCoordinator(refresh);

    const first = coordinator.refresh(1);
    const second = coordinator.refresh(2);
    older.resolve('token-1');
    newer.resolve('token-2');

    expect(await Promise.all([first, second])).toEqual(['token-1', 'token-2']);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('frees the slot of a generation after its refresh completed', async () => {
    const refresh = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce('token-1')
      .mockResolvedValueOnce('token-2');
    const coordinator = createRefreshCoordinator(refresh);

    const first = await coordinator.refresh(1);
    const second = await coordinator.refresh(1);

    expect([first, second]).toEqual(['token-1', 'token-2']);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('keeps sharing the newer refresh when an older generation finishes first', async () => {
    const older = deferred();
    const newer = deferred();
    const refresh = vi
      .fn<() => Promise<string | null>>()
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    const coordinator = createRefreshCoordinator(refresh);
    const stale = coordinator.refresh(1);
    const current = coordinator.refresh(2);
    older.resolve('token-1');
    await stale;

    const joined = coordinator.refresh(2);
    newer.resolve('token-2');

    expect(await Promise.all([current, joined])).toEqual(['token-2', 'token-2']);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
