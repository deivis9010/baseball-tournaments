import { useCallback, useEffect, useState } from 'react';

/** Loads data for a page. It must reject with an `AbortError` (or anything) once `signal` aborts. */
export type Loader<T> = (signal: AbortSignal) => Promise<T>;

export type LoadState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly data: T }
  | { readonly status: 'failed'; readonly error: unknown };

export interface UseLoadResult<T> {
  readonly state: LoadState<T>;
  /** Runs the loader again (for example from a "try again" button). */
  readonly retry: () => void;
}

interface Outcome<T> {
  readonly load: Loader<T>;
  readonly attempt: number;
  readonly state: LoadState<T>;
}

const LOADING = { status: 'loading' } as const;

/**
 * Runs `load` when the component mounts, when `load` changes (memoize it with `useCallback`) and on
 * `retry`. The previous request is aborted, and an answer of a request that is no longer the current
 * one is dropped, so a slow answer never replaces a newer one. The state is derived from the outcome
 * of the current request: there is no synchronous state change inside the effect.
 */
export function useLoad<T>(load: Loader<T>): UseLoadResult<T> {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome<T> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const settle = (state: LoadState<T>) => {
      if (!controller.signal.aborted) {
        setOutcome({ load, attempt, state });
      }
    };
    load(controller.signal).then(
      (data) => {
        settle({ status: 'loaded', data });
      },
      (error: unknown) => {
        settle({ status: 'failed', error });
      },
    );
    return () => {
      controller.abort();
    };
  }, [load, attempt]);

  const retry = useCallback(() => {
    setAttempt((current) => current + 1);
  }, []);

  const isCurrent = outcome !== null && outcome.load === load && outcome.attempt === attempt;
  return { state: isCurrent ? outcome.state : LOADING, retry };
}
