import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { AppError } from '../../common/errors/app-error';
import { AppConfigService } from '../config/app-config.service';
import { FIELD_KEY_ID_PATTERN } from '../config/field-encryption-keys';
import {
  FIELD_CIPHERTEXT_VERSION,
  FIELD_IV_BYTES,
  FIELD_TAG_BYTES,
  type ParsedFieldCiphertext,
} from './field-encryption.types';

const CIPHER = 'aes-256-gcm';
const PART_SEPARATOR = '.';
const PART_COUNT = 5;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

/** The only error a failed decryption gives: no plaintext, ciphertext, key id or key material. */
function decryptionFailed(): AppError {
  return new AppError(
    ERROR_CODES.INTERNAL_ERROR,
    HttpStatus.INTERNAL_SERVER_ERROR,
    undefined,
    'Field decryption failed',
  );
}

/** A caller bug (empty AAD, empty purpose...): names the constraint, never a value. */
function misuse(operation: 'encryption' | 'fingerprint', constraint: string): AppError {
  return new AppError(
    ERROR_CODES.INTERNAL_ERROR,
    HttpStatus.INTERNAL_SERVER_ERROR,
    undefined,
    `Field ${operation} failed: ${constraint}`,
  );
}

/** Strict, canonical, unpadded base64url of a non-empty value; `undefined` otherwise. */
function decodeBase64url(part: string): Buffer | undefined {
  if (!BASE64URL_PATTERN.test(part)) return undefined;
  const bytes = Buffer.from(part, 'base64url');
  // The round trip rejects non-canonical last characters, which `Buffer.from` silently accepts.
  return bytes.toString('base64url') === part ? bytes : undefined;
}

/** Four-byte big-endian length followed by the UTF-8 bytes: the boundary with what follows is exact. */
function lengthPrefixed(value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
}

/**
 * Encrypts personal fields with AES-256-GCM and computes their blind index (HMAC-SHA256 fingerprint),
 * as decided in ADR 0014. Generic: it knows nothing about which field or domain calls it.
 *
 * The keys are read once from `AppConfigService.fieldEncryption` and kept in private fields, so they
 * never reach `JSON.stringify`, `util.inspect` or the logger. The config buffers are never written.
 *
 * Plaintext and AAD must be non-empty: an absent value is stored as absent (no ciphertext), so an
 * empty string never needs encrypting, and an AAD is what binds the value to its record.
 */
@Injectable()
export class FieldEncryptionService {
  readonly #activeKeyId: string;
  readonly #keys: ReadonlyMap<string, Buffer>;
  readonly #fingerprintKey: Buffer;

  constructor(config: AppConfigService) {
    const keys = config.fieldEncryption;
    this.#activeKeyId = keys.activeKeyId;
    this.#keys = keys.keys;
    this.#fingerprintKey = keys.fingerprintKey;
  }

  /**
   * Encrypts with the active key and a new random IV, so two encryptions of the same value differ.
   * `aad` binds the result to its record (for example `collection:field:documentId`): decrypting
   * it with another AAD fails. Returns `v1.<keyId>.<iv>.<ciphertext>.<tag>`.
   */
  encrypt(plaintext: string, aad: string): string {
    if (plaintext.length === 0) throw misuse('encryption', 'emptyPlaintext');
    if (aad.length === 0) throw misuse('encryption', 'emptyAad');
    const key = this.#keys.get(this.#activeKeyId);
    // Unreachable: `FieldEncryptionKeys` refuses an active id outside the keyring.
    if (key === undefined) throw misuse('encryption', 'activeKeyMissing');

    const iv = randomBytes(FIELD_IV_BYTES);
    const cipher = createCipheriv(CIPHER, key, iv, { authTagLength: FIELD_TAG_BYTES });
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    return [
      FIELD_CIPHERTEXT_VERSION,
      this.#activeKeyId,
      iv.toString('base64url'),
      ciphertext.toString('base64url'),
      tag.toString('base64url'),
    ].join(PART_SEPARATOR);
  }

  /**
   * Decrypts a value of `encrypt` with the key its id names and the same `aad`. A malformed value, an
   * unknown key id, another AAD or any tampering throws `500 INTERNAL_ERROR` "Field decryption failed",
   * without plaintext, ciphertext or key material.
   */
  decrypt(value: string, aad: string): string {
    const parsed = this.#parse(value);
    const key = this.#keys.get(parsed.keyId);
    if (key === undefined || aad.length === 0) throw decryptionFailed();

    try {
      const decipher = createDecipheriv(CIPHER, key, parsed.iv, { authTagLength: FIELD_TAG_BYTES });
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(parsed.tag);
      return Buffer.concat([decipher.update(parsed.ciphertext), decipher.final()]).toString('utf8');
    } catch {
      // The Node error is dropped on purpose: the cause adds nothing a caller may act on.
      throw decryptionFailed();
    }
  }

  /**
   * True when a well-formed value was encrypted with a key that is no longer the active one (after a
   * rotation). A malformed value or an unknown key id throws as `decrypt` does: it cannot be
   * re-encrypted, and silently skipping it would hide corrupt data.
   */
  needsReEncryption(value: string): boolean {
    const { keyId } = this.#parse(value);
    if (!this.#keys.has(keyId)) throw decryptionFailed();
    return keyId !== this.#activeKeyId;
  }

  /**
   * Blind index for exact search and uniqueness: `HMAC-SHA256(fingerprintKey, len(purpose) ‖ purpose ‖
   * value)` in unpadded base64url, where `len` is the 4-byte big-endian UTF-8 length. The length prefix
   * makes the purpose/value boundary unambiguous (`('a', 'bc')` and `('ab', 'c')` differ).
   *
   * `purpose` separates domains and must be non-empty. The caller scopes it to the tenant (for example
   * `player.curp:<leagueId>`), so the same value in two tenants gives unrelated fingerprints, and passes
   * the value already normalized (the service does not trim or change case).
   */
  fingerprint(purpose: string, value: string): string {
    if (purpose.length === 0) throw misuse('fingerprint', 'emptyPurpose');
    return createHmac('sha256', this.#fingerprintKey)
      .update(lengthPrefixed(purpose))
      .update(Buffer.from(value, 'utf8'))
      .digest('base64url');
  }

  /** Splits a stored value strictly; any deviation from the v1 format is a decryption failure. */
  #parse(value: string): ParsedFieldCiphertext {
    const parts = value.split(PART_SEPARATOR);
    if (parts.length !== PART_COUNT) throw decryptionFailed();
    const [version, keyId, ivPart, ciphertextPart, tagPart] = parts;
    if (version !== FIELD_CIPHERTEXT_VERSION || keyId === undefined || !FIELD_KEY_ID_PATTERN.test(keyId)) {
      throw decryptionFailed();
    }
    const iv = ivPart === undefined ? undefined : decodeBase64url(ivPart);
    const ciphertext = ciphertextPart === undefined ? undefined : decodeBase64url(ciphertextPart);
    const tag = tagPart === undefined ? undefined : decodeBase64url(tagPart);
    if (iv?.length !== FIELD_IV_BYTES || tag?.length !== FIELD_TAG_BYTES || ciphertext === undefined) {
      throw decryptionFailed();
    }
    return { keyId, iv, ciphertext, tag };
  }
}
