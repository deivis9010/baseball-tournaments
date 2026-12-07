import type { Membership } from './membership.js';
import type { PlatformRole } from './roles.js';

/**
 * The signed-in account as `GET /api/auth/me` returns it. Only what the web needs to decide what to
 * show; it never carries the password hash, token hashes or lockout counters.
 */
export interface MeResponse {
  readonly id: string;
  readonly email: string;
  /** Absent when the account has no display name (never `''` or `null`). */
  readonly displayName?: string;
  readonly platformRoles: readonly PlatformRole[];
  /**
   * Organization roles are opaque strings here: the domain registers its own roles when the app is
   * composed, so generic code cannot narrow them.
   */
  readonly memberships: readonly Membership<string>[];
  /** `true` until the account replaces a password it did not choose; other actions are blocked. */
  readonly mustChangePassword: boolean;
}
