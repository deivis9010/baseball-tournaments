/** Shares one session refresh among every caller that needs it at the same time. */
export interface RefreshCoordinator {
  /**
   * Resolves with the new access token, or `null` when the session is lost. Rejects like the wrapped
   * refresh (also when it throws synchronously), with the same reason for every caller that shared
   * it: the HTTP client decides which failures end the session (see `createHttpClient`).
   *
   * `generation` identifies the session the caller belongs to. A refresh in flight is shared only
   * with callers of the same generation; a caller of another one starts its own refresh, so a refresh
   * of a session that ended (logout) is never handed to a later session.
   */
  refresh(generation?: number): Promise<string | null>;
}

/** Calls `refresh`, turning a synchronous throw into a rejection so the slot is always freed. */
function startRefresh(refresh: () => Promise<string | null>): Promise<string | null> {
  try {
    return refresh();
  } catch (error: unknown) {
    return Promise.reject(error instanceof Error ? error : new Error('Refresh failed.'));
  }
}

interface InFlightRefresh {
  readonly generation: number | undefined;
  readonly promise: Promise<string | null>;
}

/**
 * Wraps `refresh` so concurrent calls of the same generation share one in-flight promise
 * (single-flight). With rotated refresh tokens, two parallel refreshes would race and the loser
 * would present a revoked token. The slot is cleared when the refresh settles, so a later call
 * starts a new one. It knows nothing about the token store: the generation is just a key.
 */
export function createRefreshCoordinator(refresh: () => Promise<string | null>): RefreshCoordinator {
  let inFlight: InFlightRefresh | null = null;

  return {
    refresh: (generation) => {
      if (inFlight !== null && inFlight.generation === generation) {
        return inFlight.promise;
      }
      // `.finally` always runs asynchronously, so the slot is cleared after it was assigned, even
      // when `refresh` throws synchronously. It only clears its own slot: a refresh of a newer
      // generation may have taken it meanwhile.
      const current: InFlightRefresh = {
        generation,
        promise: startRefresh(refresh).finally(() => {
          if (inFlight === current) {
            inFlight = null;
          }
        }),
      };
      inFlight = current;
      return current.promise;
    },
  };
}
