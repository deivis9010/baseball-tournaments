import { Expose, Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';
import { FIELD_KEY_ID_PATTERN } from './field-encryption-keys';
import { IsOrigin } from './is-origin.validator';

export const NODE_ENVS = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Used when CORS_ORIGINS is not set and NODE_ENV is not `production` (the Vite dev server). */
export const DEFAULT_DEV_CORS_ORIGINS = 'http://localhost:5173';

const MONGODB_URI_PATTERN = /^mongodb(\+srv)?:\/\/\S+$/;

/** Minimum length of the HS256 signing secret: 32 characters, at least 256 bits for a random secret. */
export const JWT_ACCESS_SECRET_MIN_LENGTH = 32;

/** Minimum length of the secret shared with the edge proxy (same reasoning as the JWT secret). */
export const EDGE_PROXY_SECRET_MIN_LENGTH = 32;

/*
 * Environment variables arrive as strings. They are converted explicitly instead of with
 * class-transformer's implicit conversion, because that one turns "false" into `true`.
 * A value that cannot be converted is left as it is, so the validator rejects it.
 */
function toInteger({ value }: { value: unknown }): unknown {
  return typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value;
}

export function toBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

function toList({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') return value;
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * Environment variables of the API, validated at startup.
 *
 * - Required: NODE_ENV, MONGODB_URI, JWT_ACCESS_SECRET and the three FIELD_* keys always; CORS_ORIGINS
 *   only in production.
 * - Optional without a default: EDGE_PROXY_SECRET.
 * - Every other variable has a default (the field initializer).
 * - Checks that involve several variables live in `validateEnv` (cross-field rules).
 */
export class EnvSchema {
  /**
   * Required, no default (secure default): a deployment that forgets it fails at startup instead of
   * running in development mode (Swagger and the dev-only modules exposed). Locally it comes from the
   * env file (see `.env.example`). The `!` only tells TypeScript that `validateEnv` fills it;
   * `IsDefined` rejects a missing or empty value with a clear constraint name.
   */
  @Expose()
  @IsDefined()
  @IsIn(NODE_ENVS)
  NODE_ENV!: NodeEnv;

  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3000;

  /** Required. The empty initializer only stands for "missing"; `IsNotEmpty` rejects it. */
  @Expose()
  @IsString()
  @IsNotEmpty()
  @Matches(MONGODB_URI_PATTERN)
  MONGODB_URI = '';

  /**
   * Comma-separated list of allowed origins (`scheme://host[:port]`, no path or trailing slash).
   * Required in production (no default there).
   */
  @Expose()
  @Transform(toList)
  @IsArray()
  @ArrayNotEmpty()
  @IsOrigin({ each: true })
  CORS_ORIGINS: string[] = [];

  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(1)
  RATE_LIMIT_TTL_MS = 60000;

  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(1)
  RATE_LIMIT_LIMIT = 100;

  @Expose()
  @IsIn(LOG_LEVELS)
  LOG_LEVEL: LogLevel = 'info';

  @Expose()
  @Transform(toBoolean)
  @IsBoolean()
  TRUST_PROXY = false;

  /**
   * Required, no default (A02: no default credentials). Signs the access tokens (HS256), so it only
   * comes from the environment. `IsNotEmpty` names a missing value; `MinLength` a short one.
   */
  @Expose()
  @IsString()
  @IsNotEmpty()
  @MinLength(JWT_ACCESS_SECRET_MIN_LENGTH)
  JWT_ACCESS_SECRET = '';

  /** Lifetime of an access token: short, because it cannot be revoked before it expires. */
  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(60)
  @Max(3600)
  JWT_ACCESS_TTL_SECONDS = 900;

  /** A refresh token not used for this many days expires (idle timeout). At most REFRESH_TOKEN_MAX_DAYS. */
  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(1)
  @Max(90)
  REFRESH_TOKEN_IDLE_DAYS = 7;

  /** A session ends this many days after login, even when it is used every day (absolute timeout). */
  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(1)
  @Max(365)
  REFRESH_TOKEN_MAX_DAYS = 30;

  /** `Secure` flag of the refresh token cookie. `false` only for local HTTP; rejected in production. */
  @Expose()
  @Transform(toBoolean)
  @IsBoolean()
  AUTH_COOKIE_SECURE = true;

  /** Failed logins in a row that lock the account. */
  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(1)
  @Max(100)
  LOGIN_MAX_ATTEMPTS = 5;

  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(1)
  @Max(1440)
  LOGIN_LOCKOUT_MINUTES = 15;

  /** Stricter rate limit of the login and password reset routes, per client: LIMIT requests per TTL_MS. */
  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(1)
  @Max(1000)
  AUTH_RATE_LIMIT_LIMIT = 10;

  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(1000)
  @Max(86_400_000)
  AUTH_RATE_LIMIT_TTL_MS = 900_000;

  /**
   * Optional. Secret the edge proxy (Cloudflare Pages Function) sends in `x-edge-proxy-secret`;
   * only when it matches does the rate limit trust the client IP of `x-edge-client-ip`. Unset, those
   * headers are ignored. Never log it.
   */
  @Expose()
  @IsOptional()
  @IsString()
  @MinLength(EDGE_PROXY_SECRET_MIN_LENGTH)
  EDGE_PROXY_SECRET?: string;

  /**
   * Required, no default (ADR 0014). Keyring of the field encryption: `id:base64` entries separated by
   * commas, each key exactly 32 bytes. The format, the lengths and the cross-checks with the two
   * variables below are in `fieldEncryptionEnvErrors`. Never log it.
   */
  @Expose()
  @IsString()
  @IsNotEmpty()
  FIELD_ENCRYPTION_KEYS = '';

  /** Required. Id of the keyring entry that encrypts new values; the others only decrypt. */
  @Expose()
  @IsString()
  @IsNotEmpty()
  @Matches(FIELD_KEY_ID_PATTERN)
  FIELD_ENCRYPTION_ACTIVE_KEY_ID = '';

  /** Required. Base64 HMAC-SHA256 key of the blind index, 32 bytes, unlike every encryption key. Never log it. */
  @Expose()
  @IsString()
  @IsNotEmpty()
  FIELD_FINGERPRINT_KEY = '';
}
