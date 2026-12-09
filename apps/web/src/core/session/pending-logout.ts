/**
 * Key of the "logout not confirmed" flag in `sessionStorage`. It holds no account data or token, only
 * the fact that a sign out of this tab still has to be confirmed with the API.
 */
export const PENDING_LOGOUT_STORAGE_KEY = 'pendingLogout';

/** Remembers, across reloads of the tab, that the API has not confirmed a sign out yet. */
export interface PendingLogoutFlag {
  readonly isSet: () => boolean;
  readonly set: () => void;
  readonly clear: () => void;
}

/** `sessionStorage` when it can be used (it can throw, for example in private mode), otherwise `null`. */
function browserSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Creates the flag on `storage` (default: `sessionStorage`; `null`: memory only). Every access is
 * guarded: without storage the flag only lasts until the page is reloaded, in memory.
 */
export function createPendingLogoutFlag(storage: Storage | null = browserSessionStorage()): PendingLogoutFlag {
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
