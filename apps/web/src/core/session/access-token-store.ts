/** Holds the short-lived access token and whether the session has expired. */
export interface AccessTokenStore {
  get(): string | null;
  /**
   * Stores the renewed token of the current session (a successful refresh) and leaves the expired
   * state. Keeps the generation: requests of this session may be retried with it.
   */
  set(token: string): void;
  /**
   * Starts a new session (sign in, or anything that may change the identity) with its first token:
   * leaves the expired state and changes the generation, so a request sent before is never retried
   * with this token, even when no logout came first.
   */
  start(token: string): void;
  /** Forgets the token without marking the session as expired (for example on logout). */
  clear(): void;
  /**
   * Forgets the token and marks the session as expired. Returns `true` only when the session was not
   * expired yet, so the caller can notify the expiry once however many requests fail at the same time.
   */
  expire(): boolean;
  /** Tells whether the session expired and no new token was set since. */
  isExpired(): boolean;
  /**
   * Number that changes every time a session ends or starts (`clear`, `expire`, `start`), never on
   * `set`. A caller that awaited something (a refresh) compares it with the value it read before, to
   * drop a late result that belongs to another session.
   */
  generation(): number;
}

/**
 * Creates a store that keeps the access token only in memory, inside a closure. It is never written
 * to `localStorage`, `sessionStorage` or a JS cookie, so an XSS cannot read it after a reload and it
 * disappears with the tab. The long-lived refresh token lives in an `httpOnly` cookie set by the API.
 */
export function createAccessTokenStore(): AccessTokenStore {
  let token: string | null = null;
  let expired = false;
  let generation = 0;
  return {
    get: () => token,
    set: (value) => {
      token = value;
      expired = false;
    },
    start: (value) => {
      token = value;
      expired = false;
      generation++;
    },
    clear: () => {
      token = null;
      generation++;
    },
    expire: () => {
      token = null;
      // Always bumped, even when already expired: ending a session twice must never look like no change.
      generation++;
      if (expired) {
        return false;
      }
      expired = true;
      return true;
    },
    isExpired: () => expired,
    generation: () => generation,
  };
}

/** The store the app uses. */
export const accessTokenStore = createAccessTokenStore();
