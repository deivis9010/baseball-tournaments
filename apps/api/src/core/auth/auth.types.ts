/*
 * Plain types shared by the token services and the refresh token repository of `core/auth`.
 */
import type { ClientSession } from 'mongoose';

/** What the access token says about its holder: the account id and its `tokenVersion`. */
export interface AccessTokenClaims {
  /** Id of the account (ObjectId string). */
  readonly sub: string;
  /** `tokenVersion` of the account when the token was signed; an older version is rejected later. */
  readonly tv: number;
}

/** A signed access token and its lifetime in seconds (for the response body). */
export interface SignedAccessToken {
  readonly token: string;
  readonly expiresIn: number;
}

/**
 * A refresh token just issued. `token` is the only copy of the plaintext value (only its hash is
 * stored), so the caller puts it in the cookie at once and never logs it.
 */
export interface IssuedRefreshToken {
  readonly token: string;
  readonly familyId: string;
  /** When the token stops working: the idle limit, never after the family's absolute limit. */
  readonly expiresAt: Date;
  /** Seconds until `expiresAt`, for the cookie `Max-Age`. */
  readonly maxAgeSeconds: number;
}

/** The result of a successful rotation: the account and the token that replaces the presented one. */
export interface RotatedRefreshToken extends IssuedRefreshToken {
  readonly userId: string;
}

/** What a refresh operation receives from its caller, for the audit log. */
export interface RefreshTokenContext {
  /** `req.id` of the HTTP request, to join an audit entry with the logs. */
  readonly requestId?: string;
}

/**
 * Asked during a rotation, inside its transaction, after the presented token was claimed and before
 * the new one is inserted: may the account `userId` still hold a session? Read with `session`, so the
 * answer and the rotation commit together. `false` revokes the family in the same transaction and the
 * rotation fails with 401. The caller supplies it, so this module does not depend on how accounts are
 * stored.
 */
export type RotationAccountCheck = (userId: string, session: ClientSession) => Promise<boolean>;

/** The family and account a refresh token belongs to (what logout needs). */
export interface RefreshTokenFamilyRef {
  readonly familyId: string;
  readonly userId: string;
}

/** Fields of a new `refreshTokens` document. */
export interface CreateRefreshTokenData {
  readonly userId: string;
  readonly familyId: string;
  /** SHA-256 of the plaintext token, hex. */
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly familyExpiresAt: Date;
}

/** A stored refresh token as the rest of the module sees it (never the plaintext, which is not stored). */
export interface RefreshTokenRecord extends CreateRefreshTokenData {
  readonly id: string;
  /** Set when the token was exchanged for a new one; presenting it again after that is a reuse. */
  readonly rotatedAt?: Date;
  /** Set when the token's family was revoked (logout, reuse, password change). */
  readonly revokedAt?: Date;
}

/** What a login receives once the body is validated. The email is normalized by the service. */
export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

/** What a password change receives once the body is validated. Neither value is ever logged. */
export interface ChangePasswordInput {
  readonly currentPassword: string;
  readonly newPassword: string;
}

/** What the session endpoints receive from HTTP besides the body, for the audit log. */
export interface AuthRequestContext {
  /** `req.id` of the HTTP request, to join an audit entry with the logs. */
  readonly requestId?: string;
}

/**
 * The result of a login or refresh: the access token for the body and the refresh token for the
 * cookie. Neither is ever logged.
 */
export interface SessionTokens {
  readonly accessToken: SignedAccessToken;
  readonly refreshToken: IssuedRefreshToken;
}
