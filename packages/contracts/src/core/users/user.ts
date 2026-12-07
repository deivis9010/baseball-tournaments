import type { PlatformRole } from '../auth/index.js';

/**
 * Status of an account. Stable lowercase values: they are stored, so a value is never renamed once
 * released. An inactive account cannot sign in.
 */
export const USER_STATUSES = {
  ACTIVE: 'active',
  INACTIVE: 'inactive',
} as const;

export type UserStatus = (typeof USER_STATUSES)[keyof typeof USER_STATUSES];

/**
 * Body of the create user endpoint (super admin only). There is no password: the account gets one
 * through a password setup link.
 */
export interface CreateUserRequest {
  readonly email: string;
  readonly displayName?: string;
}

/**
 * An account as the admin endpoints return it: public fields only, dates as ISO 8601 strings in UTC.
 * Never the password hash, token hashes or lockout counters.
 */
export interface UserResponse {
  readonly id: string;
  readonly email: string;
  /** Absent when the account has no display name (never `''` or `null`). */
  readonly displayName?: string;
  readonly status: UserStatus;
  readonly platformRoles: readonly PlatformRole[];
  readonly mustChangePassword: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}
