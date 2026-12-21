/**
 * Stored format of an encrypted field (ADR 0014): `v1.<keyId>.<iv>.<ciphertext>.<tag>`, every binary
 * part in unpadded base64url, joined by dots.
 */
export const FIELD_CIPHERTEXT_VERSION = 'v1';

/** Bytes of the random AES-GCM IV, new for every encryption. */
export const FIELD_IV_BYTES = 12;

/** Bytes of the AES-GCM authentication tag. */
export const FIELD_TAG_BYTES = 16;

/** A stored value split into its parts, before any decryption. */
export interface ParsedFieldCiphertext {
  readonly keyId: string;
  readonly iv: Buffer;
  readonly ciphertext: Buffer;
  readonly tag: Buffer;
}
