import { Expose, Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { IsOrigin } from './is-origin.validator';

export const NODE_ENVS = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Used when CORS_ORIGINS is not set and NODE_ENV is not `production` (the Vite dev server). */
export const DEFAULT_DEV_CORS_ORIGINS = 'http://localhost:5173';

const MONGODB_URI_PATTERN = /^mongodb(\+srv)?:\/\/\S+$/;

/*
 * Environment variables arrive as strings. They are converted explicitly instead of with
 * class-transformer's implicit conversion, because that one turns "false" into `true`.
 * A value that cannot be converted is left as it is, so the validator rejects it.
 */
function toInteger({ value }: { value: unknown }): unknown {
  return typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value;
}

function toBoolean({ value }: { value: unknown }): unknown {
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
 * - Required: NODE_ENV and MONGODB_URI always; CORS_ORIGINS only in production.
 * - Every other variable has a default (the field initializer).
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
}
