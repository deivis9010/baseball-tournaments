import type { Abstract, NestApplicationOptions, Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/core/bootstrap/configure-app';
import { AppConfigService, type EdgeProxyConfig, type RateLimitConfig } from '../../src/core/config/app-config.service';
import type { EnvSchema } from '../../src/core/config/env.schema';

/**
 * Config values a test may change; everything else comes from the fixed test env. `nodeEnv` is
 * not offered on purpose: `development` would also switch the logger to pino-pretty.
 */
export interface ConfigOverrides {
  readonly rateLimit?: RateLimitConfig;
  readonly authRateLimit?: RateLimitConfig;
  readonly edgeProxy?: EdgeProxyConfig;
}

/** A provider replaced by a fake value (for example a recording logger or a `FakeClock`). */
export interface ProviderOverride {
  readonly provide: Type<unknown> | Abstract<unknown> | string | symbol;
  readonly useValue: unknown;
}

export interface CreateTestAppOptions {
  readonly controllers?: Type<unknown>[];
  readonly config?: ConfigOverrides;
  readonly providers?: ProviderOverride[];
}

/** The real AppConfigService with some values replaced. */
class OverriddenAppConfigService extends AppConfigService {
  constructor(
    config: ConfigService<EnvSchema, true>,
    private readonly overrides: ConfigOverrides,
  ) {
    super(config);
  }

  override get rateLimit(): RateLimitConfig {
    return this.overrides.rateLimit ?? super.rateLimit;
  }

  override get authRateLimit(): RateLimitConfig {
    return this.overrides.authRateLimit ?? super.authRateLimit;
  }

  override get edgeProxy(): EdgeProxyConfig {
    return this.overrides.edgeProxy ?? super.edgeProxy;
  }
}

/**
 * Builds the app exactly as `main.ts` does (AppModule + `configureApp`, body parser off at creation)
 * and initializes it without listening; supertest opens the server per request.
 */
export async function createTestApp(options: CreateTestAppOptions = {}): Promise<NestExpressApplication> {
  const builder = Test.createTestingModule({ imports: [AppModule], controllers: options.controllers ?? [] });
  const overrides = options.config;
  if (overrides !== undefined) {
    builder.overrideProvider(AppConfigService).useFactory({
      inject: [ConfigService],
      factory: (config: ConfigService<EnvSchema, true>) => new OverriddenAppConfigService(config, overrides),
    });
  }
  for (const { provide, useValue } of options.providers ?? []) {
    builder.overrideProvider(provide).useValue(useValue);
  }
  const moduleRef = await builder.compile();
  // Same as main.ts: `configureApp` registers the JSON parser with its limit.
  const appOptions: Pick<NestApplicationOptions, 'bodyParser'> = { bodyParser: false };
  const app = moduleRef.createNestApplication<NestExpressApplication>(appOptions);
  configureApp(app, app.get(AppConfigService));
  await app.init();
  return app;
}
