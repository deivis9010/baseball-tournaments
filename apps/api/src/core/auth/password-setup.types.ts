/*
 * Plain types of the password setup links (`core/auth/password-setup.*`).
 */

/**
 * Why a link was made. Stable lowercase values: they are stored, so a value is never renamed once
 * released. Both set a password through the same endpoint; the purpose only tells them apart in the
 * audit log.
 */
export const PASSWORD_SETUP_PURPOSES = {
  /** A new account without a password. */
  INVITE: 'invite',
  /** A super admin replaced a forgotten password. */
  RESET: 'reset',
} as const;

export type PasswordSetupPurpose = (typeof PASSWORD_SETUP_PURPOSES)[keyof typeof PASSWORD_SETUP_PURPOSES];

/** Fields of a new `passwordSetupTokens` document. */
export interface CreatePasswordSetupTokenData {
  readonly userId: string;
  readonly purpose: PasswordSetupPurpose;
  /** SHA-256 of the plaintext token, hex. */
  readonly tokenHash: string;
  readonly expiresAt: Date;
}

/** A stored link as the rest of the module sees it (never the plaintext, which is not stored). */
export interface PasswordSetupTokenRecord extends CreatePasswordSetupTokenData {
  readonly id: string;
  /** Set when the link was consumed; it never works again. */
  readonly usedAt?: Date;
}

/**
 * A link just made. `token` is the only copy of the plaintext value (only its hash is stored): it
 * goes to the response once and is never logged.
 */
export interface IssuedPasswordSetupLink {
  readonly token: string;
  readonly expiresAt: Date;
}

/** What a password reset receives once the body is validated. Neither value is ever logged. */
export interface PasswordResetInput {
  readonly token: string;
  readonly newPassword: string;
}
