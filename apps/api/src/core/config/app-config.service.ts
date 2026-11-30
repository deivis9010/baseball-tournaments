import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvSchema, LogLevel, NodeEnv } from './env.schema';

export interface RateLimitConfig {
  ttlMs: number;
  limit: number;
}

/** Typed, validated access to the configuration. The only way the app reads it. */
@Injectable()
export class AppConfigService {
  constructor(private readonly config: ConfigService<EnvSchema, true>) {}

  get nodeEnv(): NodeEnv {
    return this.config.get('NODE_ENV', { infer: true });
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }

  get port(): number {
    return this.config.get('PORT', { infer: true });
  }

  get mongodbUri(): string {
    return this.config.get('MONGODB_URI', { infer: true });
  }

  get corsOrigins(): string[] {
    return [...this.config.get('CORS_ORIGINS', { infer: true })];
  }

  get rateLimit(): RateLimitConfig {
    return {
      ttlMs: this.config.get('RATE_LIMIT_TTL_MS', { infer: true }),
      limit: this.config.get('RATE_LIMIT_LIMIT', { infer: true }),
    };
  }

  get logLevel(): LogLevel {
    return this.config.get('LOG_LEVEL', { infer: true });
  }

  get trustProxy(): boolean {
    return this.config.get('TRUST_PROXY', { infer: true });
  }
}
