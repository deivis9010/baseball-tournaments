import type { PasswordSetupLinkResponse, PlatformRole } from '../auth/index.js';
import type { PaginationQuery } from '../pagination/index.js';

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

/**
 * Body of `201` of the create user endpoint: the new account and its one-use invitation link. The
 * account has no password until it uses the link (`POST /api/auth/password-reset`).
 */
export interface CreateUserResponse {
  readonly user: UserResponse;
  readonly setupLink: PasswordSetupLinkResponse;
}

/**
 * Body of the change user status endpoint (super admin only). Deactivating an account ends its
 * sessions at once; activating it again does not restore them.
 */
export interface UpdateUserStatusRequest {
  readonly status: UserStatus;
}

/**
 * `?page&limit&email` of the account list (super admin only). `email` is a prefix, matched in any
 * case and literally (no pattern characters); without it, or with an empty one, every account is
 * listed, sorted by email.
 */
export interface ListUsersQuery extends PaginationQuery {
  readonly email?: string;
}
