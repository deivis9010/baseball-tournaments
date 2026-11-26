import { describe, expect, it } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { AppConfigService } from '../../../../src/core/config/app-config.service';
import type { EnvSchema } from '../../../../src/core/config/env.schema';
import { validateEnv } from '../../../../src/core/config/validate-env';
import { buildRawEnv } from '../../../builders/raw-env.builder';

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
});
