import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { type Loader, useLoad } from '../../../src/core/http/use-load';

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

describe('useLoad', () => {
  it('starts loading and ends with the data', async () => {
    const load: Loader<string> = () => Promise.resolve('data');

    const { result } = renderHook(() => useLoad(load));

    expect(result.current.state).toEqual({ status: 'loading' });
    await waitFor(() => {
      expect(result.current.state).toEqual({ status: 'loaded', data: 'data' });
    });
  });

  it('ends with the error when the loader rejects', async () => {
    const error = new Error('failed');
    const load: Loader<string> = () => Promise.reject(error);

    const { result } = renderHook(() => useLoad(load));

    await waitFor(() => {
      expect(result.current.state).toEqual({ status: 'failed', error });
    });
  });

  it('loads again on retry', async () => {
    const load = vi.fn<Loader<number>>().mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(2);
    const { result } = renderHook(() => useLoad(load));
    await waitFor(() => {
      expect(result.current.state.status).toBe('failed');
    });

    act(() => {
      result.current.retry();
    });

    expect(result.current.state).toEqual({ status: 'loading' });
    await waitFor(() => {
      expect(result.current.state).toEqual({ status: 'loaded', data: 2 });
    });
  });

  it('aborts the previous request and drops its late answer when the loader changes', async () => {
    const first = deferred<string>();
    const signals: AbortSignal[] = [];
    const slow: Loader<string> = (signal) => {
      signals.push(signal);
      return first.promise;
    };
    const fast: Loader<string> = () => Promise.resolve('new');
    const { result, rerender } = renderHook(({ load }) => useLoad(load), { initialProps: { load: slow } });

    rerender({ load: fast });
    await waitFor(() => {
      expect(result.current.state).toEqual({ status: 'loaded', data: 'new' });
    });
    await act(async () => {
      first.resolve('old');
      await first.promise;
    });

    expect(signals[0]?.aborted).toBe(true);
    expect(result.current.state).toEqual({ status: 'loaded', data: 'new' });
  });

  it('drops the late answer of a request replaced by retry', async () => {
    const first = deferred<string>();
    const load = vi.fn<Loader<string>>().mockReturnValueOnce(first.promise).mockResolvedValueOnce('new');
    const { result } = renderHook(() => useLoad(load));

    act(() => {
      result.current.retry();
    });
    await waitFor(() => {
      expect(result.current.state).toEqual({ status: 'loaded', data: 'new' });
    });
    await act(async () => {
      first.resolve('old');
      await first.promise;
    });

    expect(result.current.state).toEqual({ status: 'loaded', data: 'new' });
  });

  it('aborts the request when the component unmounts', () => {
    const signals: AbortSignal[] = [];
    const load: Loader<string> = (signal) => {
      signals.push(signal);
      return new Promise<string>(() => undefined);
    };
    const { unmount } = renderHook(() => useLoad(load));

    unmount();

    expect(signals[0]?.aborted).toBe(true);
  });
});
