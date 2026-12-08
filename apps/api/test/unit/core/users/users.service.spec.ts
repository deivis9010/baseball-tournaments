import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { AppError } from '../../../../src/common/errors/app-error';
import { Clock } from '../../../../src/common/time/clock';
import { AppConfigService } from '../../../../src/core/config/app-config.service';
import { isLoginLocked } from '../../../../src/core/users/login-lockout';
import { normalizeEmail } from '../../../../src/core/users/normalize-email';
import { PasswordHasher } from '../../../../src/core/users/password-hasher';
import { passwordPolicyViolations } from '../../../../src/core/users/password-policy';
import { UsersRepository } from '../../../../src/core/users/users.repository';
import { UsersService } from '../../../../src/core/users/users.service';
import type {
  CreateUserData,
  LoginLockoutPolicy,
  LoginLockoutState,
  UserRecord,
} from '../../../../src/core/users/users.types';
import { buildUserInput } from '../../../builders/user.builder';
import { FAKE_CLOCK_START, FakeClock } from '../../../helpers/fake-clock';

const FAKE_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const FAKE_HASH = '$argon2id$v=19$m=19456,t=2,p=1$fake-salt$fake-hash';
const GOOD_PASSWORD = 'fake long enough password';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');

function buildRecord(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: FAKE_ID,
    email: 'user@example.test',
    status: 'active',
    platformRoles: [],
    tokenVersion: 0,
    mustChangePassword: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

type RepositoryPort = Pick<
  UsersRepository,
  'create' | 'findById' | 'setPassword' | 'setStatus' | 'registerFailedLogin'
>;
type HasherPort = Pick<PasswordHasher, 'hash'>;

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: CreateUserData) => Promise.resolve(buildRecord({ email: data.email }))),
    findById: jest.fn((_id: string) => Promise.resolve<UserRecord | null>(buildRecord())),
    setPassword: jest.fn((_id: string, _hash: string) => Promise.resolve<UserRecord | null>(buildRecord())),
    setStatus: jest.fn((_id: string, status: UserRecord['status']) =>
      Promise.resolve<UserRecord | null>(buildRecord({ status })),
    ),
    registerFailedLogin: jest.fn((_id: string, _now: Date, _policy: LoginLockoutPolicy) =>
      Promise.resolve<LoginLockoutState | null>({ failedLoginCount: 1 }),
    ),
  };
}

async function errorOf(operation: Promise<unknown>): Promise<unknown> {
  return operation.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('UsersService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let hasher: jest.Mocked<HasherPort>;
  let service: UsersService;

  beforeEach(async () => {
    repository = fakeRepository();
    hasher = { hash: jest.fn((_password: string) => Promise.resolve(FAKE_HASH)) };
    const config: Pick<AppConfigService, 'loginLockout'> = { loginLockout: { maxAttempts: 5, lockoutMinutes: 15 } };
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: UsersRepository, useValue: repository },
        { provide: PasswordHasher, useValue: hasher },
        { provide: Clock, useValue: new FakeClock() },
        { provide: AppConfigService, useValue: config },
      ],
    }).compile();
    service = moduleRef.get(UsersService);
  });

  it('creates an account and returns its record', async () => {
    const input = buildUserInput();

    const result = await service.create(input);

    expect(repository.create).toHaveBeenCalledWith(input, undefined);
    expect(result.email).toBe(input.email);
  });

  it('answers 409 USER_EMAIL_TAKEN when the email already exists', async () => {
    repository.create.mockRejectedValue(new DuplicateKeyError(['email']));

    const error = await errorOf(service.create(buildUserInput()));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'USER_EMAIL_TAKEN', status: 409 });
    expect(error).not.toHaveProperty('cause');
  });

  it('lets any other create error propagate unchanged', async () => {
    const original = new Error('fake failure');
    repository.create.mockRejectedValue(original);

    expect(await errorOf(service.create(buildUserInput()))).toBe(original);
  });

  it('hashes and stores a password that follows the policy', async () => {
    await service.changePassword(FAKE_ID, GOOD_PASSWORD);

    expect(hasher.hash).toHaveBeenCalledWith(GOOD_PASSWORD);
    expect(repository.findById).toHaveBeenCalledWith(FAKE_ID, undefined);
    expect(repository.setPassword).toHaveBeenCalledWith(FAKE_ID, FAKE_HASH, 0, undefined);
  });

  it('answers 400 VALIDATION_FAILED on newPassword for a short password, without hashing it', async () => {
    const error = await errorOf(service.changePassword(FAKE_ID, 'short'));

    expect(error).toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 400,
      details: { fields: [{ field: 'newPassword', constraints: ['minLength'] }] },
    });
    expect(hasher.hash).not.toHaveBeenCalled();
  });

  it('rejects a password equal to the account email in another case', async () => {
    repository.findById.mockResolvedValue(buildRecord({ email: 'long.address@example.test' }));

    const error = await errorOf(service.changePassword(FAKE_ID, ' LONG.Address@Example.TEST '));

    expect(error).toMatchObject({ details: { fields: [{ constraints: ['differsFromEmail'] }] } });
  });

  it('answers 404 USER_NOT_FOUND when changing the password of a missing account', async () => {
    repository.findById.mockResolvedValue(null);

    const error = await errorOf(service.changePassword(FAKE_ID, GOOD_PASSWORD));

    expect(error).toMatchObject({ code: 'USER_NOT_FOUND', status: 404 });
  });

  it('stores the password only for the token version it read', async () => {
    repository.findById.mockResolvedValue(buildRecord({ tokenVersion: 3 }));

    await service.changePassword(FAKE_ID, GOOD_PASSWORD);

    expect(repository.setPassword).toHaveBeenCalledWith(FAKE_ID, FAKE_HASH, 3, undefined);
  });

  it('answers 409 PASSWORD_CHANGE_CONFLICT when the account changed before the password is stored', async () => {
    repository.setPassword.mockResolvedValue(null);

    const error = await errorOf(service.changePassword(FAKE_ID, GOOD_PASSWORD));

    expect(error).toMatchObject({ code: 'PASSWORD_CHANGE_CONFLICT', status: 409 });
  });

  it('deactivates an account', async () => {
    const result = await service.deactivate(FAKE_ID);

    expect(repository.setStatus).toHaveBeenCalledWith(FAKE_ID, 'inactive', undefined);
    expect(result.status).toBe('inactive');
  });

  it('answers 404 USER_NOT_FOUND when deactivating a missing account', async () => {
    repository.setStatus.mockResolvedValue(null);

    const error = await errorOf(service.deactivate(FAKE_ID));

    expect(error).toMatchObject({ code: 'USER_NOT_FOUND', status: 404 });
  });

  it('registers a failed login with the clock time and the configured lockout', async () => {
    const state = await service.registerFailedLogin(FAKE_ID);

    expect(repository.registerFailedLogin).toHaveBeenCalledWith(
      FAKE_ID,
      FAKE_CLOCK_START,
      { maxAttempts: 5, lockoutMs: 15 * 60_000 },
      undefined,
    );
    expect(state).toEqual({ failedLoginCount: 1 });
  });

  it('answers 404 USER_NOT_FOUND when registering a failed login of a missing account', async () => {
    repository.registerFailedLogin.mockResolvedValue(null);

    const error = await errorOf(service.registerFailedLogin(FAKE_ID));

    expect(error).toMatchObject({ code: 'USER_NOT_FOUND', status: 404 });
  });
});

describe('passwordPolicyViolations', () => {
  const email = 'someone@example.test';

  it('accepts 12 to 128 characters with no composition rules', () => {
    expect(passwordPolicyViolations('a'.repeat(12), email)).toEqual([]);
    expect(passwordPolicyViolations('a'.repeat(128), email)).toEqual([]);
  });

  it('rejects fewer than 12 and more than 128 characters', () => {
    expect(passwordPolicyViolations('a'.repeat(11), email)).toEqual(['minLength']);
    expect(passwordPolicyViolations('a'.repeat(129), email)).toEqual(['maxLength']);
  });

  it('counts an emoji as one character', () => {
    expect(passwordPolicyViolations('😀'.repeat(12), email)).toEqual([]);
    expect(passwordPolicyViolations('😀'.repeat(65), email)).toEqual([]);
  });

  it('rejects the account email, ignoring case and surrounding spaces', () => {
    expect(passwordPolicyViolations('  SomeOne@Example.Test', email)).toEqual(['differsFromEmail']);
  });
});

describe('isLoginLocked', () => {
  const now = new Date('2026-01-15T12:00:00.000Z');

  it('is false when the account was never locked', () => {
    expect(isLoginLocked({ failedLoginCount: 3 }, now)).toBe(false);
  });

  it('is true while lockedUntil is in the future', () => {
    expect(isLoginLocked({ failedLoginCount: 0, lockedUntil: new Date(now.getTime() + 1) }, now)).toBe(true);
  });

  it('is false once lockedUntil is reached', () => {
    expect(isLoginLocked({ failedLoginCount: 0, lockedUntil: now }, now)).toBe(false);
  });
});

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Fake.User@Example.TEST ')).toBe('fake.user@example.test');
  });
});
