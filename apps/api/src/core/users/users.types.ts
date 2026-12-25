/*
 * Plain types shared by the layers of the `users` module. They live apart from the repository so the
 * service (and later the auth module) depends on these shapes, not on the class that queries Mongo.
 */
import type { PlatformRole, UserStatus } from '@baseball-tournaments/contracts/core';

/**
 * An account as the rest of the app sees it: a plain object, `id` as a string, no Mongoose types and
 * no secrets (never the password hash or the lockout counters).
 */
export interface UserRecord {
  readonly id: string;
  /** Trimmed and lowercase. */
  readonly email: string;
  /** Absent when the account has no display name (never `''` or `null`). */
  readonly displayName?: string;
  readonly status: UserStatus;
  readonly platformRoles: readonly PlatformRole[];
  /** Carried by the access token; a token with an older version is rejected. */
  readonly tokenVersion: number;
  readonly mustChangePassword: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Login lockout state of an account. */
export interface LoginLockoutState {
  /** Consecutive failed logins since the last success or the last lock. */
  readonly failedLoginCount: number;
  /** Absent when the account was never locked. A past date means the lock is over. */
  readonly lockedUntil?: Date;
}

/** An account with what sign in needs to check it. Only the login flow reads it. */
export interface UserWithSecretRecord extends UserRecord, LoginLockoutState {
  /** Absent while an invited account has not set a password yet. */
  readonly passwordHash?: string;
}

/** Fields of a new account. The email is normalized by the repository (trim + lowercase). */
export interface CreateUserInput {
  readonly email: string;
  readonly displayName?: string;
  readonly platformRoles?: readonly PlatformRole[];
}

/** What the repository stores for a new account: the input plus an optional initial secret. */
export interface CreateUserData extends CreateUserInput {
  readonly passwordHash?: string;
  readonly mustChangePassword?: boolean;
}

/** Rules of the login lockout, read from the configuration by the service. */
export interface LoginLockoutPolicy {
  /** Consecutive failures that lock the account. */
  readonly maxAttempts: number;
  /** How long a lock lasts. */
  readonly lockoutMs: number;
}

/** Filter of the account list. An absent or empty `emailPrefix` lists every account. */
export interface UserListFilter {
  /** Start of the email, in any case; matched literally. */
  readonly emailPrefix?: string;
}
