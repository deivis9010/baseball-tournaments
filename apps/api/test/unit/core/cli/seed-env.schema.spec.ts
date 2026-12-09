import { describe, expect, it } from '@jest/globals';
import { describeError } from '../../../../src/core/cli/cli-command';
import { isProductionRunAllowed } from '../../../../src/core/cli/production-guard';
import { CommandEnvError, validateCommandGuardEnv, validateSeedEnv } from '../../../../src/core/cli/seed-env.schema';

const VALID = { SEED_ADMIN_EMAIL: 'admin@example.test', SEED_ADMIN_PASSWORD: 'fake-seed-password-for-tests-1' };

function errorOf(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('validateSeedEnv', () => {
  it('accepts valid variables and turns the guard off by default', () => {
    const env = validateSeedEnv(VALID);

    expect(env).toMatchObject({ ...VALID, CLI_ALLOW_PRODUCTION: false });
  });

  it('ignores unrelated variables', () => {
    const env = validateSeedEnv({ ...VALID, PORT: '3000' });

    expect(env).not.toHaveProperty('PORT');
  });

  it('names a malformed email without its value', () => {
    const error = errorOf(() => validateSeedEnv({ ...VALID, SEED_ADMIN_EMAIL: 'fake-not-an-email' }));

    expect(error).toBeInstanceOf(CommandEnvError);
    expect((error as CommandEnvError).details).toEqual(['SEED_ADMIN_EMAIL (isEmail)']);
    expect((error as CommandEnvError).message).not.toContain('fake-not-an-email');
  });

  it('applies the password policy only after the fields are valid', () => {
    const error = errorOf(() => validateSeedEnv({ ...VALID, SEED_ADMIN_PASSWORD: 'x'.repeat(129) }));

    expect((error as CommandEnvError).details).toEqual(['SEED_ADMIN_PASSWORD (maxLength)']);
  });

  it('counts an empty value as missing', () => {
    const error = errorOf(() => validateSeedEnv({ ...VALID, SEED_ADMIN_PASSWORD: '' }));

    expect((error as CommandEnvError).details).toEqual(['SEED_ADMIN_PASSWORD (isNotEmpty)']);
  });
});

describe('validateCommandGuardEnv', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('reads CLI_ALLOW_PRODUCTION=%s', (value, expected) => {
    const env = validateCommandGuardEnv({ CLI_ALLOW_PRODUCTION: value });

    expect(env.CLI_ALLOW_PRODUCTION).toBe(expected);
  });

  it.each(['TRUE', '1', 'yes', ' true'])('rejects the non-strict value %j instead of reading it as true', (value) => {
    const error = errorOf(() => validateCommandGuardEnv({ CLI_ALLOW_PRODUCTION: value }));

    expect((error as CommandEnvError).details).toEqual(['CLI_ALLOW_PRODUCTION (isBoolean)']);
  });
});

describe('isProductionRunAllowed', () => {
  it.each([
    ['development', false, false, true],
    ['test', false, false, true],
    ['production', false, false, false],
    ['production', true, false, false],
    ['production', false, true, false],
    ['production', true, true, true],
  ] as const)('NODE_ENV=%s, variable %s, flag %s → %s', (nodeEnv, variable, flag, expected) => {
    const allowed = isProductionRunAllowed(nodeEnv, variable, flag);

    expect(allowed).toBe(expected);
  });
});

describe('describeError', () => {
  it('replaces the message of a MongoDB driver error', () => {
    const error = new Error('fake host mongo.example.test unreachable');
    error.name = 'MongoServerSelectionError';

    const line = describeError(error);

    expect(line).toBe('MongoServerSelectionError: [driver message omitted]');
  });

  it('describes a thrown non-error by its type only', () => {
    const line = describeError('fake-secret-value');

    expect(line).toBe('[non-error thrown: string]');
  });
});
