/**
 * Keys of the field encryption (ADR 0014), parsed from the environment:
 * - `FIELD_ENCRYPTION_KEYS`: keyring of AES-256-GCM keys, `id:base64` entries separated by commas;
 * - `FIELD_ENCRYPTION_ACTIVE_KEY_ID`: the id that encrypts new values (the others only decrypt);
 * - `FIELD_FINGERPRINT_KEY`: HMAC-SHA256 key of the blind index, different from every encryption key.
 *
 * The parse never puts a key value in an error: errors are constraint names only.
 */

/** Every key is 256 bits. */
export const FIELD_KEY_BYTES = 32;

/** A key id is short and safe to store in each ciphertext (`v1.<keyId>....`). */
export const FIELD_KEY_ID_PATTERN = /^[a-z0-9]{1,16}$/;

/** Placeholder marker of `.env.example`: the placeholder keys decode to bytes starting with it. */
const PLACEHOLDER_KEY_MARKER = Buffer.from('change-me', 'utf8');

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/** Why a keyring was rejected, used as the constraint name of the env error. */
export type KeyringConstraint = 'malformedEntry' | 'invalidKeyId' | 'duplicateKeyId' | 'duplicateKey' | 'keyNot32Bytes';

export type KeyringParseResult =
  | { readonly ok: true; readonly keys: ReadonlyMap<string, Buffer> }
  | { readonly ok: false; readonly constraints: readonly KeyringConstraint[] };

/**
 * Decodes a canonical, padded base64 key of exactly 32 bytes; `undefined` otherwise. The round trip
 * rejects what `Buffer.from` would silently accept (stray characters, non-canonical last character).
 */
export function decodeFieldKey(value: string): Buffer | undefined {
  if (!BASE64_PATTERN.test(value) || value.length % 4 !== 0) return undefined;
  const key = Buffer.from(value, 'base64');
  if (key.length !== FIELD_KEY_BYTES || key.toString('base64') !== value) return undefined;
  return key;
}

/** Parses `id:base64,id:base64`. Empty entries (a trailing comma) are ignored. */
export function parseFieldKeyring(value: string): KeyringParseResult {
  const constraints = new Set<KeyringConstraint>();
  const keys = new Map<string, Buffer>();
  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  for (const entry of entries) {
    const separator = entry.indexOf(':');
    if (separator <= 0) {
      constraints.add('malformedEntry');
      continue;
    }
    const id = entry.slice(0, separator);
    const key = decodeFieldKey(entry.slice(separator + 1));
    if (!FIELD_KEY_ID_PATTERN.test(id)) constraints.add('invalidKeyId');
    else if (keys.has(id)) constraints.add('duplicateKeyId');
    if (key === undefined) {
      constraints.add('keyNot32Bytes');
      continue;
    }
    // The same key under two ids: a rotation that did not really change the key.
    if ([...keys].some(([otherId, other]) => otherId !== id && other.equals(key))) {
      constraints.add('duplicateKey');
    }
    // On any error the map is discarded, so the last entry winning on a duplicate does not matter.
    keys.set(id, key);
  }

  // A keyring of commas only: not caught by `IsNotEmpty`, and it has no key at all.
  if (entries.length === 0) constraints.add('malformedEntry');
  return constraints.size > 0 ? { ok: false, constraints: [...constraints] } : { ok: true, keys };
}

/** True for the placeholder keys of `.env.example`, which production refuses. */
export function isPlaceholderFieldKey(key: Buffer): boolean {
  return key.subarray(0, PLACEHOLDER_KEY_MARKER.length).equals(PLACEHOLDER_KEY_MARKER);
}

/**
 * The validated keys. They live in private fields, so `JSON.stringify`, `util.inspect` and the logger
 * never see them: only `activeKeyId` and `keyIds` are plain data. Never log the buffers.
 */
export class FieldEncryptionKeys {
  readonly #keys: ReadonlyMap<string, Buffer>;
  readonly #fingerprintKey: Buffer;

  constructor(
    readonly activeKeyId: string,
    keys: ReadonlyMap<string, Buffer>,
    fingerprintKey: Buffer,
  ) {
    if (!keys.has(activeKeyId)) throw new Error('FIELD_ENCRYPTION_ACTIVE_KEY_ID (notInKeyring)');
    this.#keys = new Map(keys);
    this.#fingerprintKey = fingerprintKey;
  }

  /** Ids of the keyring, the active one included. */
  get keyIds(): readonly string[] {
    return [...this.#keys.keys()];
  }

  /** Every key of the keyring by id: the active one encrypts, all of them decrypt. */
  get keys(): ReadonlyMap<string, Buffer> {
    return this.#keys;
  }

  /** HMAC-SHA256 key of the blind index (fingerprints). */
  get fingerprintKey(): Buffer {
    return this.#fingerprintKey;
  }

  toJSON(): { activeKeyId: string; keyIds: readonly string[] } {
    return { activeKeyId: this.activeKeyId, keyIds: this.keyIds };
  }
}

/** Raw values of the three variables, already checked by `validateEnv`. */
export interface FieldEncryptionEnv {
  readonly FIELD_ENCRYPTION_KEYS: string;
  readonly FIELD_ENCRYPTION_ACTIVE_KEY_ID: string;
  readonly FIELD_FINGERPRINT_KEY: string;
}

/**
 * Errors of the three variables as `VARIABLE (constraint)`, as the other env errors. Production
 * refuses the placeholder keys of `.env.example`.
 */
export function fieldEncryptionEnvErrors(env: FieldEncryptionEnv, isProduction: boolean): string[] {
  const errors: string[] = [];
  const keyring = parseFieldKeyring(env.FIELD_ENCRYPTION_KEYS);
  const fingerprintKey = decodeFieldKey(env.FIELD_FINGERPRINT_KEY);

  if (!keyring.ok) {
    errors.push(...keyring.constraints.map((constraint) => `FIELD_ENCRYPTION_KEYS (${constraint})`));
  } else {
    if (!keyring.keys.has(env.FIELD_ENCRYPTION_ACTIVE_KEY_ID)) {
      errors.push('FIELD_ENCRYPTION_ACTIVE_KEY_ID (notInKeyring)');
    }
    if (isProduction && [...keyring.keys.values()].some(isPlaceholderFieldKey)) {
      errors.push('FIELD_ENCRYPTION_KEYS (notPlaceholderInProduction)');
    }
  }

  if (fingerprintKey === undefined) {
    errors.push('FIELD_FINGERPRINT_KEY (keyNot32Bytes)');
  } else {
    if (keyring.ok && [...keyring.keys.values()].some((key) => key.equals(fingerprintKey))) {
      errors.push('FIELD_FINGERPRINT_KEY (sameAsEncryptionKey)');
    }
    if (isProduction && isPlaceholderFieldKey(fingerprintKey)) {
      errors.push('FIELD_FINGERPRINT_KEY (notPlaceholderInProduction)');
    }
  }
  return errors;
}

/** Builds the keys from values that passed `validateEnv`; throws (without values) if they did not. */
export function buildFieldEncryptionKeys(env: FieldEncryptionEnv): FieldEncryptionKeys {
  const keyring = parseFieldKeyring(env.FIELD_ENCRYPTION_KEYS);
  const fingerprintKey = decodeFieldKey(env.FIELD_FINGERPRINT_KEY);
  if (!keyring.ok || fingerprintKey === undefined) {
    throw new Error('Invalid field encryption keys: run validateEnv first');
  }
  return new FieldEncryptionKeys(env.FIELD_ENCRYPTION_ACTIVE_KEY_ID, keyring.keys, fingerprintKey);
}
