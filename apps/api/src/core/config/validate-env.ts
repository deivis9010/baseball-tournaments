import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DEFAULT_DEV_CORS_ORIGINS, EnvSchema } from './env.schema';
import { fieldEncryptionEnvErrors } from './field-encryption-keys';

/** Prefix of the placeholder secret of `.env.example`; production refuses to start with it. */
export const PLACEHOLDER_SECRET_PREFIX = 'change-me';

/** Empty variables (`PORT=` in a .env file) count as not set: their default applies, or a required one fails. */
function withoutEmptyValues(raw: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== undefined && value !== ''));
}

/** Variables valid on their own but not together, as `VARIABLE (constraint)` like the per-field errors. */
function crossFieldErrors(env: EnvSchema): string[] {
  const errors: string[] = [];
  const isProduction = env.NODE_ENV === 'production';
  if (isProduction && !env.AUTH_COOKIE_SECURE) {
    errors.push('AUTH_COOKIE_SECURE (secureInProduction)');
  }
  if (isProduction && env.JWT_ACCESS_SECRET.startsWith(PLACEHOLDER_SECRET_PREFIX)) {
    errors.push('JWT_ACCESS_SECRET (notPlaceholderInProduction)');
  }
  if (isProduction && env.EDGE_PROXY_SECRET?.startsWith(PLACEHOLDER_SECRET_PREFIX) === true) {
    errors.push('EDGE_PROXY_SECRET (notPlaceholderInProduction)');
  }
  if (env.REFRESH_TOKEN_IDLE_DAYS > env.REFRESH_TOKEN_MAX_DAYS) {
    errors.push('REFRESH_TOKEN_IDLE_DAYS (notAboveRefreshTokenMaxDays)');
  }
  errors.push(...fieldEncryptionEnvErrors(env, isProduction));
  return errors;
}

/**
 * Validates and converts the raw environment. Throws an error that names the invalid
 * variables and the failed constraints, never their values (they may be secrets).
 */
export function validateEnv(raw: Record<string, unknown>): EnvSchema {
  const input = withoutEmptyValues(raw);
  if (input.CORS_ORIGINS === undefined && input.NODE_ENV !== 'production') {
    input.CORS_ORIGINS = DEFAULT_DEV_CORS_ORIGINS;
  }

  const env = plainToInstance(EnvSchema, input, { excludeExtraneousValues: true, exposeDefaultValues: true });
  const fieldErrors = validateSync(env).map(
    (error) => `${error.property} (${Object.keys(error.constraints ?? {}).join(', ')})`,
  );
  // Cross-field rules only run on values that passed their own checks, so they never read a wrong type.
  const details = fieldErrors.length > 0 ? fieldErrors : crossFieldErrors(env);

  if (details.length > 0) {
    throw new Error(`Invalid environment variables: ${details.join('; ')}`);
  }

  return env;
}
