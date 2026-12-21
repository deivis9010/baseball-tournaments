import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvSchema, LogLevel, NodeEnv } from './env.schema';
import { buildFieldEncryptionKeys, type FieldEncryptionKeys } from './field-encryption-keys';

export interface RateLimitConfig {
  ttlMs: number;
  limit: number;
}

export interface AccessTokenConfig {
  /** HS256 signing secret. Never log it. */
  secret: string;
  ttlSeconds: number;
}

export interface RefreshTokenConfig {
  /** Expires when unused for this many days. */
  idleDays: number;
  /** Expires this many days after login, used or not. */
  maxDays: number;
}

export interface AuthCookieConfig {
  secure: boolean;
}

export interface LoginLockoutConfig {
  maxAttempts: number;
  lockoutMinutes: number;
}

export interface EdgeProxyConfig {
  /** Secret shared with the edge proxy; `undefined` when not configured. Never log it. */
  secret: string | undefined;
}

/** Typed, validated access to the configuration. The only way the app reads it. */
@Injectable()
export class AppConfigService {
  /** Parsed once, on first use. A private field, so it never shows when the service is inspected. */
  #fieldEncryption: FieldEncryptionKeys | undefined;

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

  get accessToken(): AccessTokenConfig {
    return {
      secret: this.config.get('JWT_ACCESS_SECRET', { infer: true }),
      ttlSeconds: this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true }),
    };
  }

  get refreshToken(): RefreshTokenConfig {
    return {
      idleDays: this.config.get('REFRESH_TOKEN_IDLE_DAYS', { infer: true }),
      maxDays: this.config.get('REFRESH_TOKEN_MAX_DAYS', { infer: true }),
    };
  }

  get authCookie(): AuthCookieConfig {
    return { secure: this.config.get('AUTH_COOKIE_SECURE', { infer: true }) };
  }

  get loginLockout(): LoginLockoutConfig {
    return {
      maxAttempts: this.config.get('LOGIN_MAX_ATTEMPTS', { infer: true }),
      lockoutMinutes: this.config.get('LOGIN_LOCKOUT_MINUTES', { infer: true }),
    };
  }

  /** Stricter limit of the login and password reset routes (the global one is `rateLimit`). */
  get authRateLimit(): RateLimitConfig {
    return {
      ttlMs: this.config.get('AUTH_RATE_LIMIT_TTL_MS', { infer: true }),
      limit: this.config.get('AUTH_RATE_LIMIT_LIMIT', { infer: true }),
    };
  }

  /** The edge proxy in front of the API (see `createThrottleTracker`). */
  get edgeProxy(): EdgeProxyConfig {
    return { secret: this.config.get('EDGE_PROXY_SECRET', { infer: true }) };
  }

  /** Keys of the field encryption and of the blind index (ADR 0014). Never log the key buffers. */
  get fieldEncryption(): FieldEncryptionKeys {
    this.#fieldEncryption ??= buildFieldEncryptionKeys({
      FIELD_ENCRYPTION_KEYS: this.config.get('FIELD_ENCRYPTION_KEYS', { infer: true }),
      FIELD_ENCRYPTION_ACTIVE_KEY_ID: this.config.get('FIELD_ENCRYPTION_ACTIVE_KEY_ID', { infer: true }),
      FIELD_FINGERPRINT_KEY: this.config.get('FIELD_FINGERPRINT_KEY', { infer: true }),
    });
    return this.#fieldEncryption;
  }
}
