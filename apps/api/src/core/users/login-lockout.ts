import type { LoginLockoutState } from './users.types';

/**
 * True while a lock is in force. A lock ends by itself when `lockedUntil` passes; nothing has to
 * clear it, so the check depends only on the injected clock (`now`).
 */
export function isLoginLocked(state: LoginLockoutState, now: Date): boolean {
  return state.lockedUntil !== undefined && state.lockedUntil.getTime() > now.getTime();
}
