import { Expose, plainToInstance, Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsNotEmpty, IsString, validateSync } from 'class-validator';
import { MaxTextLength } from '../../common/validation/text-length.decorator';
import { toBoolean } from '../config/env.schema';
import { passwordPolicyViolations } from '../users/password-policy';
import { USER_EMAIL_MAX_LENGTH } from '../users/schemas/user.schema';

/**
 * Variables of the production guard, read by every command (`seed`, `password-link`). Off by
 * default: running a command against production needs this variable AND the `--allow-production`
 * flag (`isProductionRunAllowed`).
 */
export class CommandGuardEnvSchema {
  @Expose()
  @Transform(toBoolean)
  @IsBoolean()
  CLI_ALLOW_PRODUCTION = false;
}

/**
 * Variables of the `seed` command. The API never reads them (they are not in `EnvSchema`), so the
 * running API never holds the seed password. Both are required and have no default (OWASP A02: no
 * default credentials); the empty initializers only stand for "missing", which `IsNotEmpty` rejects.
 * The password must also follow the password policy (`validateSeedEnv`).
 */
export class SeedEnvSchema extends CommandGuardEnvSchema {
  @Expose()
  @IsString()
  @IsNotEmpty()
  @IsEmail()
  @MaxTextLength(USER_EMAIL_MAX_LENGTH)
  SEED_ADMIN_EMAIL = '';

  @Expose()
  @IsString()
  @IsNotEmpty()
  SEED_ADMIN_PASSWORD = '';
}

/** Validation errors of a command's variables: names and failed constraints only, never values. */
export class CommandEnvError extends Error {
  override readonly name = 'CommandEnvError';

  constructor(readonly details: readonly string[]) {
    super(`Invalid environment variables: ${details.join('; ')}`);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** @throws CommandEnvError naming the invalid variables (never their values). */
export function validateCommandGuardEnv(raw: Record<string, unknown>): CommandGuardEnvSchema {
  return validateInto(CommandGuardEnvSchema, raw, () => []);
}

/**
 * Validates the seed variables, including the password policy (12 to 128 characters, not the
 * email). The error names the variable and the broken rules, e.g. `SEED_ADMIN_PASSWORD (minLength)`.
 *
 * @throws CommandEnvError naming the invalid variables (never their values).
 */
export function validateSeedEnv(raw: Record<string, unknown>): SeedEnvSchema {
  return validateInto(SeedEnvSchema, raw, (env) => {
    const violations = passwordPolicyViolations(env.SEED_ADMIN_PASSWORD, env.SEED_ADMIN_EMAIL);
    return violations.length === 0 ? [] : [`SEED_ADMIN_PASSWORD (${violations.join(', ')})`];
  });
}

/** Like `validateEnv`: empty values count as not set, unknown variables are dropped. */
function validateInto<T extends object>(
  schema: new () => T,
  raw: Record<string, unknown>,
  extraRules: (env: T) => string[],
): T {
  const input = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== undefined && value !== ''));
  const env = plainToInstance(schema, input, { excludeExtraneousValues: true, exposeDefaultValues: true });
  const fieldErrors = validateSync(env).map(
    (error) => `${error.property} (${Object.keys(error.constraints ?? {}).join(', ')})`,
  );
  // Extra rules only run on values that passed their own checks.
  const details = fieldErrors.length > 0 ? fieldErrors : extraRules(env);
  if (details.length > 0) throw new CommandEnvError(details);
  return env;
}
