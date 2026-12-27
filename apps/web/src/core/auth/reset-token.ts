/**
 * The token of a password setup link travels in the fragment of the reset page (`#token=<token>`).
 * Pure helpers, shared by the reset page that reads it and the account page that builds the link.
 */

/** Name of the fragment parameter that carries the setup link token: `#token=<token>`. */
export const RESET_TOKEN_PARAM = 'token';

/** Reads the setup link token from a location hash (`#token=...`), or `null` when there is none. */
export function readResetToken(hash: string): string | null {
  const token = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash).get(RESET_TOKEN_PARAM);
  return token === null || token === '' ? null : token;
}
