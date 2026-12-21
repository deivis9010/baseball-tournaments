import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { AppError } from '../../../../src/common/errors/app-error';
import { AppConfigService } from '../../../../src/core/config/app-config.service';
import type { EnvSchema } from '../../../../src/core/config/env.schema';
import { validateEnv } from '../../../../src/core/config/validate-env';
import { FieldEncryptionService } from '../../../../src/core/crypto/field-encryption.service';
import { buildRawEnv } from '../../../builders/raw-env.builder';

/** Keys generated for this run only: never real keys. */
const KEY_1 = randomBytes(32).toString('base64');
const KEY_2 = randomBytes(32).toString('base64');
const FINGERPRINT_KEY = randomBytes(32).toString('base64');
const OTHER_FINGERPRINT_KEY = randomBytes(32).toString('base64');

const AAD = 'players:curp:65a1b2c3d4e5f6a7b8c9d0e1';
const PLAINTEXT = 'XAXX000101HYNXXXA0';

interface ServiceOptions {
  readonly keyring?: string;
  readonly activeKeyId?: string;
  readonly fingerprintKey?: string;
}

function buildService(options: ServiceOptions = {}): FieldEncryptionService {
  const env = validateEnv(
    buildRawEnv({
      FIELD_ENCRYPTION_KEYS: options.keyring ?? `k1:${KEY_1}`,
      FIELD_ENCRYPTION_ACTIVE_KEY_ID: options.activeKeyId ?? 'k1',
      FIELD_FINGERPRINT_KEY: options.fingerprintKey ?? FINGERPRINT_KEY,
    }),
  );
  return new FieldEncryptionService(new AppConfigService(new ConfigService<EnvSchema, true>(env)));
}

/** Replaces part `index` (0 = version ... 4 = tag) of a stored value. */
function withPart(value: string, index: number, part: string): string {
  const parts = value.split('.');
  parts[index] = part;
  return parts.join('.');
}

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Re-encodes a 16-byte part with a different unused low bit: other text, the same decoded bytes. */
function nonCanonical(part: string): string {
  const last = BASE64URL_ALPHABET.indexOf(part.slice(-1));
  return `${part.slice(0, -1)}${BASE64URL_ALPHABET.charAt(last ^ 1)}`;
}

/** Flips the first bit of a base64url part, keeping its length. */
function flipFirstBit(part: string): string {
  const bytes = Buffer.from(part, 'base64url');
  bytes.writeUInt8(bytes.readUInt8(0) ^ 1, 0);
  return bytes.toString('base64url');
}

/** Runs `act` and returns the AppError it throws, failing the test otherwise. */
function catchAppError(act: () => unknown): AppError {
  try {
    act();
  } catch (error: unknown) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('expected an AppError');
}

describe('FieldEncryptionService', () => {
  describe('encrypt and decrypt', () => {
    it('round-trips a value with the same AAD', () => {
      const service = buildService();

      const result = service.decrypt(service.encrypt(PLAINTEXT, AAD), AAD);

      expect(result).toBe(PLAINTEXT);
    });

    it('round-trips unicode text', () => {
      const service = buildService();
      const plaintext = 'Peña Ñandú 野球 ⚾';

      const result = service.decrypt(service.encrypt(plaintext, AAD), AAD);

      expect(result).toBe(plaintext);
    });

    it('emits the v1 format with the active key id and base64url parts of the right size', () => {
      const service = buildService();

      const result = service.encrypt(PLAINTEXT, AAD);

      const [version, keyId, iv, ciphertext, tag] = result.split('.');
      expect({ version, keyId }).toEqual({ version: 'v1', keyId: 'k1' });
      expect(Buffer.from(iv ?? '', 'base64url')).toHaveLength(12);
      expect(Buffer.from(ciphertext ?? '', 'base64url')).toHaveLength(Buffer.byteLength(PLAINTEXT));
      expect(Buffer.from(tag ?? '', 'base64url')).toHaveLength(16);
      expect(result).toMatch(/^[A-Za-z0-9_.-]+$/);
    });

    it('gives a different value on every encryption of the same plaintext', () => {
      const service = buildService();

      const first = service.encrypt(PLAINTEXT, AAD);
      const second = service.encrypt(PLAINTEXT, AAD);

      expect(first).not.toBe(second);
      expect(first.split('.')[2]).not.toBe(second.split('.')[2]);
    });

    it('does not contain the plaintext', () => {
      const service = buildService();

      const result = service.encrypt(PLAINTEXT, AAD);

      expect(result).not.toContain(PLAINTEXT);
      expect(result).not.toContain(Buffer.from(PLAINTEXT).toString('base64url'));
    });

    it.each([
      ['an empty plaintext', '', AAD, 'emptyPlaintext'],
      ['an empty AAD', PLAINTEXT, '', 'emptyAad'],
    ])('refuses to encrypt %s', (_case, plaintext, aad, constraint) => {
      const service = buildService();

      const error = catchAppError(() => service.encrypt(plaintext, aad));

      expect(error.code).toBe(ERROR_CODES.INTERNAL_ERROR);
      expect(error.status).toBe(500);
      expect(error.message).toBe(`Field encryption failed: ${constraint}`);
    });
  });

  describe('decryption failures', () => {
    const service = buildService();
    const stored = service.encrypt(PLAINTEXT, AAD);

    it.each([
      ['another AAD', stored, `${AAD}x`],
      ['an empty AAD', stored, ''],
      ['a tampered IV', withPart(stored, 2, flipFirstBit(stored.split('.')[2] ?? '')), AAD],
      ['a tampered ciphertext', withPart(stored, 3, flipFirstBit(stored.split('.')[3] ?? '')), AAD],
      ['a tampered tag', withPart(stored, 4, flipFirstBit(stored.split('.')[4] ?? '')), AAD],
      ['an unknown key id', withPart(stored, 1, 'k9'), AAD],
      ['an invalid key id', withPart(stored, 1, 'K1'), AAD],
      ['another version', withPart(stored, 0, 'v2'), AAD],
      ['too few parts', stored.split('.').slice(0, 4).join('.'), AAD],
      ['too many parts', `${stored}.x`, AAD],
      ['an empty value', '', AAD],
      ['an IV of 11 bytes', withPart(stored, 2, randomBytes(11).toString('base64url')), AAD],
      ['a tag of 12 bytes', withPart(stored, 4, randomBytes(12).toString('base64url')), AAD],
      [
        'the real tag truncated to 12 bytes',
        withPart(
          stored,
          4,
          Buffer.from(stored.split('.')[4] ?? '', 'base64url')
            .subarray(0, 12)
            .toString('base64url'),
        ),
        AAD,
      ],
      ['an empty ciphertext', withPart(stored, 3, ''), AAD],
      ['a part with invalid characters', withPart(stored, 3, 'ab+/'), AAD],
      ['a padded part', withPart(stored, 4, `${stored.split('.')[4] ?? ''}==`), AAD],
      ['a non-canonical part', withPart(stored, 3, 'AB'), AAD],
      [
        'a non-canonical tag that decodes to the real tag',
        withPart(stored, 4, nonCanonical(stored.split('.')[4] ?? '')),
        AAD,
      ],
    ])('fails with a generic INTERNAL_ERROR for %s', (_case, value, aad) => {
      const error = catchAppError(() => service.decrypt(value, aad));

      expect(error.code).toBe(ERROR_CODES.INTERNAL_ERROR);
      expect(error.status).toBe(500);
      expect(error.message).toBe('Field decryption failed');
      expect(error.details).toBeUndefined();
    });

    it('leaks neither plaintext, ciphertext nor key material in the error', () => {
      const error = catchAppError(() => service.decrypt(stored, 'another-record'));

      const shown = `${inspect(error)} ${JSON.stringify(error)} ${error.message}`;
      for (const secret of [PLAINTEXT, ...stored.split('.').slice(2), KEY_1, FINGERPRINT_KEY]) {
        expect(shown).not.toContain(secret);
      }
    });
  });

  describe('key rotation', () => {
    const oldService = buildService();
    const rotated = buildService({ keyring: `k1:${KEY_1},k2:${KEY_2}`, activeKeyId: 'k2' });
    const oldValue = oldService.encrypt(PLAINTEXT, AAD);

    it('decrypts a value of the previous key', () => {
      const result = rotated.decrypt(oldValue, AAD);

      expect(result).toBe(PLAINTEXT);
    });

    it('encrypts new values with the active key', () => {
      const result = rotated.encrypt(PLAINTEXT, AAD);

      expect(result.split('.')[1]).toBe('k2');
      expect(rotated.decrypt(result, AAD)).toBe(PLAINTEXT);
    });

    it('says a value of the previous key needs re-encryption', () => {
      const result = rotated.needsReEncryption(oldValue);

      expect(result).toBe(true);
    });

    it('says a value of the active key does not need re-encryption', () => {
      const result = rotated.needsReEncryption(rotated.encrypt(PLAINTEXT, AAD));

      expect(result).toBe(false);
    });

    it('cannot decrypt a value whose key left the keyring', () => {
      const withoutK1 = buildService({ keyring: `k2:${KEY_2}`, activeKeyId: 'k2' });

      const error = catchAppError(() => withoutK1.decrypt(oldValue, AAD));

      expect(error.message).toBe('Field decryption failed');
    });

    it('fails a key id swapped for another key of the keyring', () => {
      const error = catchAppError(() => rotated.decrypt(withPart(oldValue, 1, 'k2'), AAD));

      expect(error.code).toBe(ERROR_CODES.INTERNAL_ERROR);
    });

    it.each([
      ['a malformed value', 'not-a-ciphertext'],
      ['an unknown key id', withPart(oldValue, 1, 'k9')],
    ])('refuses to judge %s for re-encryption', (_case, value) => {
      const error = catchAppError(() => rotated.needsReEncryption(value));

      expect(error.message).toBe('Field decryption failed');
    });
  });

  describe('fingerprint', () => {
    const service = buildService();

    it('is deterministic', () => {
      const first = service.fingerprint('player.curp:league-1', PLAINTEXT);
      const second = buildService().fingerprint('player.curp:league-1', PLAINTEXT);

      expect(first).toBe(second);
    });

    it('is unpadded base64url of 32 bytes', () => {
      const result = service.fingerprint('player.curp:league-1', PLAINTEXT);

      expect(result).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('changes with the fingerprint key', () => {
      const other = buildService({ fingerprintKey: OTHER_FINGERPRINT_KEY });

      const result = other.fingerprint('player.curp:league-1', PLAINTEXT);

      expect(result).not.toBe(service.fingerprint('player.curp:league-1', PLAINTEXT));
    });

    it('does not depend on the encryption keys', () => {
      const other = buildService({ keyring: `k2:${KEY_2}`, activeKeyId: 'k2' });

      const result = other.fingerprint('player.curp:league-1', PLAINTEXT);

      expect(result).toBe(service.fingerprint('player.curp:league-1', PLAINTEXT));
    });

    it('changes with the purpose, which carries the tenant', () => {
      const league1 = service.fingerprint('player.curp:league-1', PLAINTEXT);
      const league2 = service.fingerprint('player.curp:league-2', PLAINTEXT);

      expect(league1).not.toBe(league2);
    });

    it('keeps the purpose and value boundary unambiguous', () => {
      const first = service.fingerprint('a', 'bc');
      const second = service.fingerprint('ab', 'c');

      expect(first).not.toBe(second);
    });

    it('does not contain the value', () => {
      const result = service.fingerprint('player.curp:league-1', PLAINTEXT);

      expect(result).not.toContain(PLAINTEXT);
    });

    it('refuses an empty purpose', () => {
      const error = catchAppError(() => service.fingerprint('', PLAINTEXT));

      expect(error.code).toBe(ERROR_CODES.INTERNAL_ERROR);
      expect(error.message).toBe('Field fingerprint failed: emptyPurpose');
    });
  });

  describe('configuration keys', () => {
    function buildConfig(): AppConfigService {
      const env = validateEnv(
        buildRawEnv({
          FIELD_ENCRYPTION_KEYS: `k1:${KEY_1},k2:${KEY_2}`,
          FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k2',
          FIELD_FINGERPRINT_KEY: FINGERPRINT_KEY,
        }),
      );
      return new AppConfigService(new ConfigService<EnvSchema, true>(env));
    }

    it('reads the keys from the configuration only once', () => {
      const config = buildConfig();
      const read = jest.spyOn(config, 'fieldEncryption', 'get');
      const service = new FieldEncryptionService(config);

      service.decrypt(service.encrypt(PLAINTEXT, AAD), AAD);
      service.fingerprint('player.curp:league-1', PLAINTEXT);
      service.needsReEncryption(service.encrypt(PLAINTEXT, AAD));

      expect(read).toHaveBeenCalledTimes(1);
    });

    it('never writes the key buffers of the configuration', () => {
      const config = buildConfig();
      const keys = config.fieldEncryption;
      const before = [...keys.keys.values(), keys.fingerprintKey].map((key) => Buffer.from(key));
      const service = new FieldEncryptionService(config);

      const stored = service.encrypt(PLAINTEXT, AAD);
      service.decrypt(stored, AAD);
      service.fingerprint('player.curp:league-1', PLAINTEXT);
      expect(() => service.decrypt(stored, 'another-record')).toThrow(AppError);

      const after = [...keys.keys.values(), keys.fingerprintKey];
      expect(after).toEqual(before);
    });
  });

  it('keeps the keys out of JSON and util.inspect', () => {
    const service = buildService();

    const shown = `${inspect(service, { depth: 5 })} ${JSON.stringify(service)}`;

    for (const key of [KEY_1, FINGERPRINT_KEY]) {
      expect(shown).not.toContain(key);
      // `util.inspect` prints a Buffer as `<Buffer 6b 31 ...>`.
      const firstBytes = [...Buffer.from(key, 'base64').subarray(0, 8)].map((byte) =>
        byte.toString(16).padStart(2, '0'),
      );
      expect(shown).not.toContain(firstBytes.join(' '));
    }
  });
});
