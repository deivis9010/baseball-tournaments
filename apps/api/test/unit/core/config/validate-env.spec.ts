import { describe, expect, it } from '@jest/globals';
import { PLACEHOLDER_SECRET_PREFIX, validateEnv } from '../../../../src/core/config/validate-env';
import {
  buildRawEnv,
  FAKE_FIELD_KEY_1,
  FAKE_FIELD_KEY_2,
  FAKE_FINGERPRINT_KEY,
  fakeFieldKey,
} from '../../../builders/raw-env.builder';

describe('validateEnv', () => {
  it('rejects a missing MONGODB_URI naming the variable', () => {
    const raw = buildRawEnv({ MONGODB_URI: undefined });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/MONGODB_URI/);
  });

  it('rejects a MONGODB_URI without a mongodb scheme', () => {
    const raw = buildRawEnv({ MONGODB_URI: 'postgres://localhost/fake' });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/MONGODB_URI \(matches\)/);
  });

  it('accepts a mongodb+srv URI', () => {
    const raw = buildRawEnv({ MONGODB_URI: 'mongodb+srv://cluster.example.net/fake-db' });

    const env = validateEnv(raw);

    expect(env.MONGODB_URI).toBe('mongodb+srv://cluster.example.net/fake-db');
  });

  it('rejects an invalid CORS origin', () => {
    const raw = buildRawEnv({ CORS_ORIGINS: 'http://localhost:5173,not-a-url' });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/CORS_ORIGINS \(isOrigin\)/);
  });

  it.each(['http://localhost:5173', 'https://app.example.com', 'https://app.example.com:8443'])(
    'accepts the bare origin %s',
    (origin) => {
      const raw = buildRawEnv({ CORS_ORIGINS: origin });

      const env = validateEnv(raw);

      expect(env.CORS_ORIGINS).toEqual([origin]);
    },
  );

  it.each([
    'https://app.example.com/',
    'https://app.example.com/path',
    'https://fake-user:fake-pass@app.example.com',
    'ftp://app.example.com',
    'https://app.example.com?a=1',
    'https://app.example.com#top',
    'HTTPS://APP.EXAMPLE.COM',
  ])('rejects %s because it is not a bare http(s) origin', (origin) => {
    const raw = buildRawEnv({ CORS_ORIGINS: origin });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/CORS_ORIGINS \(isOrigin\)/);
  });

  it.each(['http://*.example.com', 'https://*', 'https://app.*.example.com:8443'])(
    'rejects the wildcard origin %s because CORS needs exact origins',
    (origin) => {
      const raw = buildRawEnv({ CORS_ORIGINS: origin });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/CORS_ORIGINS \(isOrigin\)/);
    },
  );

  it('does not include an invalid CORS origin in the error message', () => {
    const raw = buildRawEnv({ CORS_ORIGINS: 'https://fake-user:fake-pass@app.example.com' });

    const act = (): unknown => validateEnv(raw);

    expect(act).not.toThrow(/fake-user|fake-pass/);
  });

  it('does not include the invalid value in the error message', () => {
    const secretLikeValue = 'redis://fake-user:fake-secret-value@localhost';
    const raw = buildRawEnv({ MONGODB_URI: secretLikeValue, PORT: 'fake-port-value' });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/MONGODB_URI.*PORT|PORT.*MONGODB_URI/);
    expect(act).not.toThrow(/fake-secret-value|fake-port-value/);
  });

  it('does not include the credentials of an invalid mongodb URI in the error message', () => {
    const raw = buildRawEnv({ MONGODB_URI: 'mongodb://fake-user:S3cretPass@fake host/fake-db' });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/MONGODB_URI \(matches\)/);
    expect(act).not.toThrow(/S3cretPass|fake-user/);
  });

  it('rejects a missing NODE_ENV instead of falling back to development', () => {
    const raw = buildRawEnv({ NODE_ENV: undefined });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/NODE_ENV \(isDefined/);
  });

  it('rejects an empty NODE_ENV instead of falling back to development', () => {
    const raw = buildRawEnv({ NODE_ENV: '' });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/NODE_ENV \(isDefined/);
  });

  it.each(['development', 'test', 'production'])('accepts NODE_ENV %s', (nodeEnv) => {
    const raw = buildRawEnv({ NODE_ENV: nodeEnv, CORS_ORIGINS: 'https://app.example.com' });

    const env = validateEnv(raw);

    expect(env.NODE_ENV).toBe(nodeEnv);
  });

  it('rejects an unknown NODE_ENV', () => {
    const raw = buildRawEnv({ NODE_ENV: 'staging' });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/NODE_ENV \(isIn\)/);
  });

  it('applies the defaults of every optional variable', () => {
    const raw = buildRawEnv();

    const env = validateEnv(raw);

    expect(env).toMatchObject({
      PORT: 3000,
      CORS_ORIGINS: ['http://localhost:5173'],
      RATE_LIMIT_TTL_MS: 60000,
      RATE_LIMIT_LIMIT: 100,
      LOG_LEVEL: 'info',
      TRUST_PROXY: false,
      JWT_ACCESS_TTL_SECONDS: 900,
      REFRESH_TOKEN_IDLE_DAYS: 7,
      REFRESH_TOKEN_MAX_DAYS: 30,
      AUTH_COOKIE_SECURE: true,
      LOGIN_MAX_ATTEMPTS: 5,
      LOGIN_LOCKOUT_MINUTES: 15,
      AUTH_RATE_LIMIT_LIMIT: 10,
      AUTH_RATE_LIMIT_TTL_MS: 900000,
    });
  });

  it('drops a variable outside the schema instead of rejecting it, even an invalid value', () => {
    // A removed variable (here a made-up REMOVED_SETTING) still present in an old local env file
    // must not stop the API, even when its value would be invalid.
    const raw = buildRawEnv({ REMOVED_SETTING: 'not-a-number' });

    const env = validateEnv(raw);

    expect(env).not.toHaveProperty('REMOVED_SETTING');
  });

  it('treats an empty variable as not set', () => {
    const raw = buildRawEnv({ PORT: '' });

    const env = validateEnv(raw);

    expect(env.PORT).toBe(3000);
  });

  it('converts numeric variables to integers', () => {
    const raw = buildRawEnv({ PORT: '8080', RATE_LIMIT_TTL_MS: '1000', RATE_LIMIT_LIMIT: '5' });

    const env = validateEnv(raw);

    expect([env.PORT, env.RATE_LIMIT_TTL_MS, env.RATE_LIMIT_LIMIT]).toEqual([8080, 1000, 5]);
  });

  it('rejects a port out of range', () => {
    const raw = buildRawEnv({ PORT: '70000' });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/PORT \(max\)/);
  });

  it('parses CORS_ORIGINS into a trimmed array', () => {
    const raw = buildRawEnv({ CORS_ORIGINS: 'https://app.example.com, http://localhost:5173 ,' });

    const env = validateEnv(raw);

    expect(env.CORS_ORIGINS).toEqual(['https://app.example.com', 'http://localhost:5173']);
  });

  it('requires CORS_ORIGINS in production', () => {
    const raw = buildRawEnv({ NODE_ENV: 'production' });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/CORS_ORIGINS \(arrayNotEmpty\)/);
  });

  it('parses TRUST_PROXY "true" as true', () => {
    const raw = buildRawEnv({ TRUST_PROXY: 'true' });

    const env = validateEnv(raw);

    expect(env.TRUST_PROXY).toBe(true);
  });

  it('parses TRUST_PROXY "false" as false', () => {
    const raw = buildRawEnv({ TRUST_PROXY: 'false' });

    const env = validateEnv(raw);

    expect(env.TRUST_PROXY).toBe(false);
  });

  it('rejects a TRUST_PROXY that is not true or false', () => {
    const raw = buildRawEnv({ TRUST_PROXY: 'yes' });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/TRUST_PROXY \(isBoolean\)/);
  });

  it('rejects an unknown LOG_LEVEL', () => {
    const raw = buildRawEnv({ LOG_LEVEL: 'verbose' });

    const act = (): unknown => validateEnv(raw);

    expect(act).toThrow(/LOG_LEVEL \(isIn\)/);
  });

  it('returns only the declared variables', () => {
    const raw = buildRawEnv({ UNRELATED_VARIABLE: 'fake' });

    const env = validateEnv(raw);

    expect(env).not.toHaveProperty('UNRELATED_VARIABLE');
  });

  describe('auth variables', () => {
    it('rejects a missing JWT_ACCESS_SECRET naming the variable', () => {
      const raw = buildRawEnv({ JWT_ACCESS_SECRET: undefined });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/JWT_ACCESS_SECRET \([^)]*isNotEmpty/);
    });

    it('rejects a JWT_ACCESS_SECRET shorter than 32 characters without showing it', () => {
      const raw = buildRawEnv({ JWT_ACCESS_SECRET: 'fake-short-value' });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/JWT_ACCESS_SECRET \(minLength\)/);
      expect(act).not.toThrow(/fake-short-value/);
    });

    it('accepts a JWT_ACCESS_SECRET of exactly 32 characters', () => {
      const secret = 'x'.repeat(32);
      const raw = buildRawEnv({ JWT_ACCESS_SECRET: secret });

      const env = validateEnv(raw);

      expect(env.JWT_ACCESS_SECRET).toBe(secret);
    });

    it('rejects the placeholder secret of .env.example in production', () => {
      const raw = buildRawEnv({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.example.com',
        JWT_ACCESS_SECRET: `${PLACEHOLDER_SECRET_PREFIX}-${'x'.repeat(32)}`,
      });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/JWT_ACCESS_SECRET \(notPlaceholderInProduction\)/);
    });

    it('accepts the placeholder secret outside production', () => {
      const raw = buildRawEnv({ JWT_ACCESS_SECRET: `${PLACEHOLDER_SECRET_PREFIX}-${'x'.repeat(32)}` });

      const act = (): unknown => validateEnv(raw);

      expect(act).not.toThrow();
    });

    it('rejects AUTH_COOKIE_SECURE=false in production', () => {
      const raw = buildRawEnv({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.example.com',
        AUTH_COOKIE_SECURE: 'false',
      });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/AUTH_COOKIE_SECURE \(secureInProduction\)/);
    });

    it('accepts AUTH_COOKIE_SECURE=false outside production', () => {
      const raw = buildRawEnv({ AUTH_COOKIE_SECURE: 'false' });

      const env = validateEnv(raw);

      expect(env.AUTH_COOKIE_SECURE).toBe(false);
    });

    it('rejects an AUTH_COOKIE_SECURE that is not true or false', () => {
      const raw = buildRawEnv({ AUTH_COOKIE_SECURE: 'yes' });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/AUTH_COOKIE_SECURE \(isBoolean\)/);
    });

    it('rejects a refresh idle timeout longer than the absolute one', () => {
      const raw = buildRawEnv({ REFRESH_TOKEN_IDLE_DAYS: '20', REFRESH_TOKEN_MAX_DAYS: '10' });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/REFRESH_TOKEN_IDLE_DAYS \(notAboveRefreshTokenMaxDays\)/);
    });

    it('accepts a refresh idle timeout equal to the absolute one', () => {
      const raw = buildRawEnv({ REFRESH_TOKEN_IDLE_DAYS: '10', REFRESH_TOKEN_MAX_DAYS: '10' });

      const env = validateEnv(raw);

      expect([env.REFRESH_TOKEN_IDLE_DAYS, env.REFRESH_TOKEN_MAX_DAYS]).toEqual([10, 10]);
    });

    it('reports only the field errors when a value is also invalid on its own', () => {
      const raw = buildRawEnv({ REFRESH_TOKEN_IDLE_DAYS: 'fake', REFRESH_TOKEN_MAX_DAYS: '10' });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/REFRESH_TOKEN_IDLE_DAYS \([^)]*isInt/);
      expect(act).not.toThrow(/notAboveRefreshTokenMaxDays/);
    });

    it.each([
      ['JWT_ACCESS_TTL_SECONDS', '59', 'min'],
      ['JWT_ACCESS_TTL_SECONDS', '3601', 'max'],
      ['REFRESH_TOKEN_IDLE_DAYS', '0', 'min'],
      ['REFRESH_TOKEN_MAX_DAYS', '366', 'max'],
      ['LOGIN_MAX_ATTEMPTS', '0', 'min'],
      ['LOGIN_LOCKOUT_MINUTES', '1441', 'max'],
      ['AUTH_RATE_LIMIT_LIMIT', '0', 'min'],
      ['AUTH_RATE_LIMIT_TTL_MS', '999', 'min'],
    ])('rejects %s=%s (%s)', (name, value, constraint) => {
      const raw = buildRawEnv({ [name]: value });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(new RegExp(`${name} \\([^)]*\\b${constraint}\\b`));
    });

    it('converts the auth numbers to integers', () => {
      const raw = buildRawEnv({ LOGIN_MAX_ATTEMPTS: '3', AUTH_RATE_LIMIT_TTL_MS: '60000' });

      const env = validateEnv(raw);

      expect([env.LOGIN_MAX_ATTEMPTS, env.AUTH_RATE_LIMIT_TTL_MS]).toEqual([3, 60000]);
    });
  });

  describe('EDGE_PROXY_SECRET', () => {
    const production = { NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example.com' };

    it('is optional, also in production', () => {
      const env = validateEnv(buildRawEnv(production));

      expect(env.EDGE_PROXY_SECRET).toBeUndefined();
    });

    it('treats an empty value as not set', () => {
      const env = validateEnv(buildRawEnv({ ...production, EDGE_PROXY_SECRET: '' }));

      expect(env.EDGE_PROXY_SECRET).toBeUndefined();
    });

    it('accepts a value of exactly 32 characters', () => {
      const secret = 'y'.repeat(32);

      const env = validateEnv(buildRawEnv({ ...production, EDGE_PROXY_SECRET: secret }));

      expect(env.EDGE_PROXY_SECRET).toBe(secret);
    });

    it('rejects a value shorter than 32 characters without showing it', () => {
      const raw = buildRawEnv({ EDGE_PROXY_SECRET: 'fake-short-edge-value' });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/EDGE_PROXY_SECRET \(minLength\)/);
      expect(act).not.toThrow(/fake-short-edge-value/);
    });

    it('rejects the placeholder value of .env.example in production', () => {
      const raw = buildRawEnv({ ...production, EDGE_PROXY_SECRET: `${PLACEHOLDER_SECRET_PREFIX}-${'x'.repeat(32)}` });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/EDGE_PROXY_SECRET \(notPlaceholderInProduction\)/);
    });

    it('accepts the placeholder value outside production', () => {
      const raw = buildRawEnv({ EDGE_PROXY_SECRET: `${PLACEHOLDER_SECRET_PREFIX}-${'x'.repeat(32)}` });

      const act = (): unknown => validateEnv(raw);

      expect(act).not.toThrow();
    });
  });

  describe('field encryption keys', () => {
    const production = { NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example.com' };
    const placeholderKey = fakeFieldKey(`${PLACEHOLDER_SECRET_PREFIX}-xxxxxxxxxxxxxxxxxxxxxx`);
    const shortKey = Buffer.from('fake-short-key-value').toString('base64');
    /** 32 fake bytes whose base64 has `+` and `/`, written in base64url (`-` and `_`) instead. */
    const base64urlKey = Buffer.alloc(32, 0xfb).toString('base64url');
    /** Last character `R` has unused low bits set: `Buffer.from` still decodes 32 bytes, but not canonically. */
    const nonCanonicalKey = `${Buffer.alloc(32, 1).toString('base64').slice(0, -2)}R=`;
    /** Every test value that holds key material, so an error message can be checked against all of them. */
    const keyValues = [FAKE_FIELD_KEY_1, FAKE_FIELD_KEY_2, FAKE_FINGERPRINT_KEY, placeholderKey, shortKey];

    function expectNoKeyValue(act: () => unknown): void {
      for (const value of keyValues) {
        expect(act).not.toThrow(value);
      }
    }

    it('accepts a keyring with an active key and a different fingerprint key', () => {
      const raw = buildRawEnv({
        FIELD_ENCRYPTION_KEYS: `k1:${FAKE_FIELD_KEY_1}, k2:${FAKE_FIELD_KEY_2},`,
        FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k2',
      });

      const env = validateEnv(raw);

      expect(env.FIELD_ENCRYPTION_ACTIVE_KEY_ID).toBe('k2');
    });

    it.each(['FIELD_ENCRYPTION_KEYS', 'FIELD_ENCRYPTION_ACTIVE_KEY_ID', 'FIELD_FINGERPRINT_KEY'])(
      'rejects a missing %s naming the variable',
      (name) => {
        const raw = buildRawEnv({ [name]: undefined });

        const act = (): unknown => validateEnv(raw);

        expect(act).toThrow(new RegExp(`${name} \\([^)]*isNotEmpty`));
      },
    );

    it.each([
      ['an entry without id', FAKE_FIELD_KEY_1, 'malformedEntry'],
      ['an entry with an empty id', `:${FAKE_FIELD_KEY_1}`, 'malformedEntry'],
      ['commas only', ' , ,', 'malformedEntry'],
      ['an id with capitals', `K1:${FAKE_FIELD_KEY_1}`, 'invalidKeyId'],
      ['an id longer than 16 characters', `${'k'.repeat(17)}:${FAKE_FIELD_KEY_1}`, 'invalidKeyId'],
      ['a duplicated id', `k1:${FAKE_FIELD_KEY_1},k1:${FAKE_FIELD_KEY_2}`, 'duplicateKeyId'],
      ['the same key under two ids', `k1:${FAKE_FIELD_KEY_1},k2:${FAKE_FIELD_KEY_1}`, 'duplicateKey'],
      ['a key shorter than 32 bytes', `k1:${shortKey}`, 'keyNot32Bytes'],
      ['a key that is not base64', `k1:${'*'.repeat(44)}`, 'keyNot32Bytes'],
      ['an unpadded key', `k1:${FAKE_FIELD_KEY_1.replace(/=+$/, '')}`, 'keyNot32Bytes'],
      ['an empty key', 'k1:', 'keyNot32Bytes'],
      ['a base64url key', `k1:${base64urlKey}`, 'keyNot32Bytes'],
      ['a non-canonical base64 key', `k1:${nonCanonicalKey}`, 'keyNot32Bytes'],
      [
        'a key with inner whitespace',
        `k1:${FAKE_FIELD_KEY_1.slice(0, 20)} ${FAKE_FIELD_KEY_1.slice(20)}`,
        'keyNot32Bytes',
      ],
    ])('rejects a keyring with %s without showing it', (_case, keyring, constraint) => {
      const raw = buildRawEnv({ FIELD_ENCRYPTION_KEYS: keyring });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(new RegExp(`FIELD_ENCRYPTION_KEYS \\(${constraint}\\)`));
      expectNoKeyValue(act);
    });

    it('rejects a key longer than 32 bytes', () => {
      const raw = buildRawEnv({ FIELD_ENCRYPTION_KEYS: `k1:${Buffer.alloc(33, 7).toString('base64')}` });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/FIELD_ENCRYPTION_KEYS \(keyNot32Bytes\)/);
    });

    it('rejects an active key id that is not in the keyring', () => {
      const raw = buildRawEnv({ FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k9' });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/FIELD_ENCRYPTION_ACTIVE_KEY_ID \(notInKeyring\)/);
      expectNoKeyValue(act);
    });

    it('rejects an active key id with an invalid format', () => {
      const raw = buildRawEnv({ FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'K-1' });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/FIELD_ENCRYPTION_ACTIVE_KEY_ID \(matches\)/);
    });

    it('rejects a fingerprint key that is not 32 bytes without showing it', () => {
      const raw = buildRawEnv({ FIELD_FINGERPRINT_KEY: shortKey });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/FIELD_FINGERPRINT_KEY \(keyNot32Bytes\)/);
      expectNoKeyValue(act);
    });

    it('rejects a fingerprint key equal to an encryption key without showing it', () => {
      const raw = buildRawEnv({
        FIELD_ENCRYPTION_KEYS: `k1:${FAKE_FIELD_KEY_1},k2:${FAKE_FIELD_KEY_2}`,
        FIELD_FINGERPRINT_KEY: FAKE_FIELD_KEY_2,
      });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/FIELD_FINGERPRINT_KEY \(sameAsEncryptionKey\)/);
      expectNoKeyValue(act);
    });

    it('rejects a placeholder encryption key in production without showing it', () => {
      const raw = buildRawEnv({
        ...production,
        FIELD_ENCRYPTION_KEYS: `k1:${FAKE_FIELD_KEY_1},k0:${placeholderKey}`,
      });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/FIELD_ENCRYPTION_KEYS \(notPlaceholderInProduction\)/);
      expectNoKeyValue(act);
    });

    it('rejects a placeholder fingerprint key in production without showing it', () => {
      const raw = buildRawEnv({ ...production, FIELD_FINGERPRINT_KEY: placeholderKey });

      const act = (): unknown => validateEnv(raw);

      expect(act).toThrow(/FIELD_FINGERPRINT_KEY \(notPlaceholderInProduction\)/);
      expectNoKeyValue(act);
    });

    it('accepts the placeholder keys outside production', () => {
      const raw = buildRawEnv({
        FIELD_ENCRYPTION_KEYS: `k1:${placeholderKey}`,
        FIELD_FINGERPRINT_KEY: FAKE_FIELD_KEY_2,
      });

      const act = (): unknown => validateEnv(raw);

      expect(act).not.toThrow();
    });

    it('accepts the placeholder keys of .env.example outside production and refuses them in production', () => {
      const example = {
        FIELD_ENCRYPTION_KEYS: `k1:${fakeFieldKey('change-me-field-encryption-key-1')}`,
        FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k1',
        FIELD_FINGERPRINT_KEY: fakeFieldKey('change-me-fingerprint-key-xxxxxx'),
      };

      const inDevelopment = (): unknown => validateEnv(buildRawEnv(example));
      const inProduction = (): unknown => validateEnv(buildRawEnv({ ...production, ...example }));

      expect(inDevelopment).not.toThrow();
      expect(inProduction).toThrow(
        /FIELD_ENCRYPTION_KEYS \(notPlaceholderInProduction\).*FIELD_FINGERPRINT_KEY \(notPlaceholderInProduction\)/,
      );
    });
  });
});
