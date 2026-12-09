import type { Membership } from './membership.js';
import type { PlatformRole } from './roles.js';

/**
 * Routes of the signed-in account ("my account"), relative to the API prefix (`/api`). They are not
 * under `/auth`: they take the access token (`Authorization: Bearer`), not the refresh cookie.
 */
export const ACCOUNT_PATHS = {
  ME: '/me',
  PASSWORD: '/me/password',
} as const;

export type AccountPath = (typeof ACCOUNT_PATHS)[keyof typeof ACCOUNT_PATHS];

/**
 * The signed-in account as `GET /api/me` returns it. Only what the web needs to decide what to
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
