import { describe, expect, it } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { AppConfigService } from '../../../../src/core/config/app-config.service';
import type { EnvSchema } from '../../../../src/core/config/env.schema';
import { validateEnv } from '../../../../src/core/config/validate-env';
import { inspect } from 'node:util';
import {
  buildRawEnv,
  FAKE_FIELD_KEY_1,
  FAKE_FIELD_KEY_2,
  FAKE_FINGERPRINT_KEY,
} from '../../../builders/raw-env.builder';

function buildAppConfig(overrides: Record<string, string> = {}): AppConfigService {
  const env = validateEnv(buildRawEnv(overrides));
  return new AppConfigService(new ConfigService<EnvSchema, true>(env));
}

describe('AppConfigService', () => {
  it('exposes the validated values through typed getters', () => {
    const config = buildAppConfig({ PORT: '4000', LOG_LEVEL: 'debug', TRUST_PROXY: 'true' });

    const values = {
      port: config.port,
      nodeEnv: config.nodeEnv,
      mongodbUri: config.mongodbUri,
      corsOrigins: config.corsOrigins,
      rateLimit: config.rateLimit,
      logLevel: config.logLevel,
      trustProxy: config.trustProxy,
    };

    expect(values).toEqual({
      port: 4000,
      nodeEnv: 'development',
      mongodbUri: 'mongodb://localhost:27017/fake-db?replicaSet=rs0',
      corsOrigins: ['http://localhost:5173'],
      rateLimit: { ttlMs: 60000, limit: 100 },
      logLevel: 'debug',
      trustProxy: true,
    });
  });

  it('exposes the auth values grouped by concern', () => {
    const config = buildAppConfig({
      JWT_ACCESS_SECRET: 'fake-jwt-access-secret-yyyyyyyyyyyyyyyy',
      JWT_ACCESS_TTL_SECONDS: '600',
      REFRESH_TOKEN_IDLE_DAYS: '3',
      REFRESH_TOKEN_MAX_DAYS: '20',
      AUTH_COOKIE_SECURE: 'false',
      LOGIN_MAX_ATTEMPTS: '4',
      LOGIN_LOCKOUT_MINUTES: '30',
      AUTH_RATE_LIMIT_LIMIT: '8',
      AUTH_RATE_LIMIT_TTL_MS: '60000',
    });

    const values = {
      accessToken: config.accessToken,
      refreshToken: config.refreshToken,
      authCookie: config.authCookie,
      loginLockout: config.loginLockout,
      authRateLimit: config.authRateLimit,
    };

    expect(values).toEqual({
      accessToken: { secret: 'fake-jwt-access-secret-yyyyyyyyyyyyyyyy', ttlSeconds: 600 },
      refreshToken: { idleDays: 3, maxDays: 20 },
      authCookie: { secure: false },
      loginLockout: { maxAttempts: 4, lockoutMinutes: 30 },
      authRateLimit: { ttlMs: 60000, limit: 8 },
    });
  });

  it('reports production only when NODE_ENV is production', () => {
    const production = buildAppConfig({ NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example.com' });
    const development = buildAppConfig();

    const flags = [production.isProduction, development.isProduction];

    expect(flags).toEqual([true, false]);
  });

  it('returns a copy of the CORS origins', () => {
    const config = buildAppConfig();

    config.corsOrigins.push('https://other.example.com');

    expect(config.corsOrigins).toEqual(['http://localhost:5173']);
  });

  it('exposes the edge proxy secret, or undefined when it is not set', () => {
    const secret = 'fake-edge-proxy-secret-xxxxxxxxxxxxxxxx';

    const values = [buildAppConfig({ EDGE_PROXY_SECRET: secret }).edgeProxy, buildAppConfig().edgeProxy];

    expect(values).toEqual([{ secret }, { secret: undefined }]);
  });

  describe('fieldEncryption', () => {
    const keyring = {
      FIELD_ENCRYPTION_KEYS: `k1:${FAKE_FIELD_KEY_1},k2:${FAKE_FIELD_KEY_2}`,
      FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k2',
    };

    it('exposes the keyring as decoded 32-byte keys by id, with the active id', () => {
      const config = buildAppConfig(keyring);

      const { activeKeyId, keyIds, keys } = config.fieldEncryption;

      expect({ activeKeyId, keyIds }).toEqual({ activeKeyId: 'k2', keyIds: ['k1', 'k2'] });
      expect(keys.get('k1')?.equals(Buffer.from(FAKE_FIELD_KEY_1, 'base64'))).toBe(true);
      expect(keys.get('k2')?.length).toBe(32);
    });

    it('exposes the decoded fingerprint key', () => {
      const config = buildAppConfig();

      const { fingerprintKey } = config.fieldEncryption;

      expect(fingerprintKey.equals(Buffer.from(FAKE_FINGERPRINT_KEY, 'base64'))).toBe(true);
    });

    it('parses the keys once and returns the same object afterwards', () => {
      const config = buildAppConfig();

      const [first, second] = [config.fieldEncryption, config.fieldEncryption];

      expect(first).toBe(second);
    });

    it('keeps the key material out of JSON and of util.inspect', () => {
      const config = buildAppConfig(keyring);

      const json = JSON.stringify(config.fieldEncryption);
      const inspected = inspect(config.fieldEncryption, { depth: 5, showHidden: true });

      expect(JSON.parse(json)).toEqual({ activeKeyId: 'k2', keyIds: ['k1', 'k2'] });
      expect(inspected).not.toContain('Buffer');
      expect(inspected).toContain('k2');
    });
  });
});
