import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DEFAULT_DEV_CORS_ORIGINS, EnvSchema } from './env.schema';

/** Empty variables (`PORT=` in a .env file) count as not set: their default applies, or a required one fails. */
function withoutEmptyValues(raw: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== undefined && value !== ''));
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
  const errors = validateSync(env);

  if (errors.length > 0) {
    const details = errors.map((error) => `${error.property} (${Object.keys(error.constraints ?? {}).join(', ')})`);
    throw new Error(`Invalid environment variables: ${details.join('; ')}`);
  }

  return env;
}
