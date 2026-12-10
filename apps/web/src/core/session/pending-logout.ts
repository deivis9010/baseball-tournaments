/**
 * Key of the "logout not confirmed" flag in `localStorage`. It holds no account data or token, only
 * the marker `'1'`: a sign out still has to be confirmed with the API. `localStorage` (not
 * `sessionStorage`) so that a new tab, a reload of another tab or a browser restart also retries the
 * logout instead of restoring the session from the refresh cookie. The worst case of a stale flag is
 * one extra logout, which the API treats as idempotent.
 */
export const PENDING_LOGOUT_STORAGE_KEY = 'pendingLogout';

/** Remembers, across reloads and tabs of the origin, that the API has not confirmed a sign out yet. */
export interface PendingLogoutFlag {
  readonly isSet: () => boolean;
  readonly set: () => void;
  readonly clear: () => void;
}

/** `localStorage` when it can be used (it can throw, for example in private mode), otherwise `null`. */
function browserLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Creates the flag on `storage` (default: `localStorage`; `null`: memory only). Every access is
 * guarded: without storage the flag only lasts until the page is reloaded, in memory.
 */
export function createPendingLogoutFlag(storage: Storage | null = browserLocalStorage()): PendingLogoutFlag {
  let inMemory = false;
  return {
    isSet: () => {
      try {
        return storage?.getItem(PENDING_LOGOUT_STORAGE_KEY) === '1' || inMemory;
      } catch {
        return inMemory;
      }
    },
    set: () => {
      inMemory = true;
      try {
        storage?.setItem(PENDING_LOGOUT_STORAGE_KEY, '1');
      } catch {
        // Storage unavailable: the flag lasts until the page is reloaded.
      }
    },
    clear: () => {
      inMemory = false;
      try {
        storage?.removeItem(PENDING_LOGOUT_STORAGE_KEY);
      } catch {
        // Nothing stored to remove.
      }
    },
  };
}
