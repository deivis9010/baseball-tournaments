/*
 * Plain types shared by the token services and the refresh token repository of `core/auth`.
 */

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
