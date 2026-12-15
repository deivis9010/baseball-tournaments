import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { Clock } from '../../../../src/common/time/clock';
import { CORE_AUDIT_ACTIONS } from '../../../../src/core/audit-log/audit-actions';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import type { AuditLogEntry, AuditLogRecord } from '../../../../src/core/audit-log/audit-log.types';
import { AccessTokenService } from '../../../../src/core/auth/access-token.service';
import { AccountService } from '../../../../src/core/auth/account.service';
import type { AccessTokenClaims, IssuedRefreshToken, SignedAccessToken } from '../../../../src/core/auth/auth.types';
import type { AuthenticatedUser } from '../../../../src/core/auth/authenticated-user';
import { RefreshTokenService } from '../../../../src/core/auth/refresh-token.service';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { PasswordHasher } from '../../../../src/core/users/password-hasher';
import { UsersRepository } from '../../../../src/core/users/users.repository';
import { UsersService } from '../../../../src/core/users/users.service';
import type { LoginLockoutState, UserRecord, UserWithSecretRecord } from '../../../../src/core/users/users.types';
import { FAKE_CLOCK_START, FakeClock } from '../../../helpers/fake-clock';

const FAKE_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const FAKE_HASH = '$argon2id$v=19$m=19456,t=2,p=1$fake-salt$fake-hash';
const NEW_HASH = '$argon2id$v=19$m=19456,t=2,p=1$fake-salt$fake-new-hash';
const CURRENT_PASSWORD = 'fake-current-password';
const NEW_PASSWORD = 'fake-new-password-2';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
// Only compared by identity: the fake transaction hands it to every write.
const FAKE_SESSION = { id: 'fake-session' } as unknown as ClientSession;
const ISSUED: IssuedRefreshToken = {
  token: 'fake-refresh-token',
  familyId: '665f1c2e8a1b2c3d4e5f6a7c',
  expiresAt: CREATED_AT,
  maxAgeSeconds: 604_800,
};

function buildRecord(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: FAKE_ID,
    email: 'user@example.test',
    displayName: 'Fake User',
    status: 'active',
    platformRoles: [],
    tokenVersion: 0,
    mustChangePassword: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function buildSecretRecord(overrides: Partial<UserWithSecretRecord> = {}): UserWithSecretRecord {
  return { ...buildRecord(), failedLoginCount: 0, passwordHash: FAKE_HASH, ...overrides };
}

type RepositoryPort = Pick<UsersRepository, 'findById' | 'findByIdWithSecret' | 'setPassword'>;
type UsersServicePort = Pick<UsersService, 'registerFailedLogin'>;
type HasherPort = Pick<PasswordHasher, 'hash' | 'verify' | 'verifyDummy'>;
type RefreshPort = Pick<RefreshTokenService, 'issue' | 'revokeAllOfUser'>;
type AccessPort = Pick<AccessTokenService, 'sign'>;
type AuditPort = Pick<AuditLogService, 'record'>;

async function errorOf(operation: Promise<unknown>): Promise<unknown> {
  return operation.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('AccountService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let usersService: jest.Mocked<UsersServicePort>;
  let hasher: jest.Mocked<HasherPort>;
  let refreshTokens: jest.Mocked<RefreshPort>;
  let accessTokens: jest.Mocked<AccessPort>;
  let auditLog: jest.Mocked<AuditPort>;
  let service: AccountService;
  /** How many times the fake transaction runs its work (2 = one retry). */
  let attempts: number;

  beforeEach(async () => {
    repository = {
      findById: jest.fn((_id: string) => Promise.resolve<UserRecord | null>(buildRecord())),
      findByIdWithSecret: jest.fn((_id: string) => Promise.resolve<UserWithSecretRecord | null>(buildSecretRecord())),
      setPassword: jest.fn((_id: string, _hash: string) =>
        Promise.resolve<UserRecord | null>(buildRecord({ tokenVersion: 1 })),
      ),
    };
    usersService = {
      registerFailedLogin: jest.fn((_id: string) => Promise.resolve<LoginLockoutState>({ failedLoginCount: 1 })),
    };
    hasher = {
      hash: jest.fn((_password: string) => Promise.resolve(NEW_HASH)),
      verify: jest.fn((_hash: string, password: string) => Promise.resolve(password === CURRENT_PASSWORD)),
      verifyDummy: jest.fn((_password: string) => Promise.resolve<false>(false)),
    };
    refreshTokens = {
      issue: jest.fn((_userId: string) => Promise.resolve(ISSUED)),
      revokeAllOfUser: jest.fn((_userId: string) => Promise.resolve(2)),
    };
    accessTokens = {
      sign: jest.fn((_claims: AccessTokenClaims) =>
        Promise.resolve<SignedAccessToken>({ token: 'fake-access', expiresIn: 900 }),
      ),
    };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        Promise.resolve<AuditLogRecord>({ ...entry, id: FAKE_ID, at: FAKE_CLOCK_START }),
      ),
    };
    attempts = 1;
    const transactions: Pick<TransactionRunner, 'run'> = {
      // Runs `work` `attempts` times, like Mongoose retrying after a transient error; the last result wins.
      run: async <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => {
        for (let attempt = 1; attempt < attempts; attempt += 1) await work(FAKE_SESSION);
        return work(FAKE_SESSION);
      },
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        AccountService,
        { provide: UsersRepository, useValue: repository },
        { provide: UsersService, useValue: usersService },
        { provide: PasswordHasher, useValue: hasher },
        { provide: AccessTokenService, useValue: accessTokens },
        { provide: RefreshTokenService, useValue: refreshTokens },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
        { provide: Clock, useValue: new FakeClock() },
      ],
    }).compile();
    service = moduleRef.get(AccountService);
  });

  const change = (newPassword: string = NEW_PASSWORD, currentPassword: string = CURRENT_PASSWORD): Promise<unknown> =>
    service.changePassword(FAKE_ID, { currentPassword, newPassword }, { requestId: 'fake-request' });

  describe('getMe', () => {
    const user: AuthenticatedUser = {
      id: FAKE_ID,
      platformRoles: [],
      memberships: [
        {
          organizationId: '665f1c2e8a1b2c3d4e5f6a70',
          organizationName: 'Fake League',
          organizationSlug: 'fake-league',
          role: 'fakeRole',
          scope: { type: 'team', id: FAKE_ID },
        },
      ],
      mustChangePassword: false,
    };

    it('returns only the public fields of the account and the memberships of the request', async () => {
      repository.findById.mockResolvedValue(buildSecretRecord({ failedLoginCount: 3, lockedUntil: CREATED_AT }));

      const me = await service.getMe(user);

      expect(me).toStrictEqual({
        id: FAKE_ID,
        email: 'user@example.test',
        displayName: 'Fake User',
        platformRoles: [],
        memberships: user.memberships,
        mustChangePassword: false,
      });
    });

    it('answers 401 UNAUTHENTICATED when the account vanished', async () => {
      repository.findById.mockResolvedValue(null);

      expect(await errorOf(service.getMe(user))).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
    });
  });

  describe('changePassword', () => {
    it('stores the new hash, revokes every session, records the change and issues a new session in one transaction', async () => {
      const tokens = await change();

      expect(hasher.hash).toHaveBeenCalledWith(NEW_PASSWORD);
      expect(repository.setPassword).toHaveBeenCalledWith(FAKE_ID, NEW_HASH, 0, FAKE_SESSION);
      expect(refreshTokens.revokeAllOfUser).toHaveBeenCalledWith(FAKE_ID, FAKE_SESSION);
      expect(refreshTokens.issue).toHaveBeenCalledWith(FAKE_ID, FAKE_SESSION);
      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: CORE_AUDIT_ACTIONS.USER_PASSWORD_CHANGED,
          actorType: 'user',
          actorId: FAKE_ID,
          entityType: 'user',
          entityId: FAKE_ID,
          requestId: 'fake-request',
        },
        FAKE_SESSION,
      );
      expect(tokens).toEqual({ accessToken: { token: 'fake-access', expiresIn: 900 }, refreshToken: ISSUED });
    });

    it('revokes the old sessions before issuing the new one', async () => {
      await change();

      const [revokeOrder] = refreshTokens.revokeAllOfUser.mock.invocationCallOrder;
      const [issueOrder] = refreshTokens.issue.mock.invocationCallOrder;
      expect(revokeOrder).toBeLessThan(issueOrder ?? 0);
    });

    it('signs the new access token with the raised token version', async () => {
      await change();

      expect(accessTokens.sign).toHaveBeenCalledWith({ sub: FAKE_ID, tv: 1 });
    });

    it('answers 400 CURRENT_PASSWORD_INCORRECT for a wrong current password and counts it towards the lockout', async () => {
      const error = await errorOf(change(NEW_PASSWORD, 'fake-wrong-password'));

      expect(error).toMatchObject({ code: 'CURRENT_PASSWORD_INCORRECT', status: 400 });
      expect(usersService.registerFailedLogin).toHaveBeenCalledWith(FAKE_ID);
      expect(auditLog.record).toHaveBeenCalledTimes(1);
      expect(auditLog.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: CORE_AUDIT_ACTIONS.AUTH_PASSWORD_CHANGE_FAILED, reason: 'wrongPassword' }),
      );
      expect(repository.setPassword).not.toHaveBeenCalled();
    });

    it('records the lock when the wrong current password starts it', async () => {
      usersService.registerFailedLogin.mockResolvedValue({
        failedLoginCount: 0,
        lockedUntil: new Date(FAKE_CLOCK_START.getTime() + 60_000),
      });

      await errorOf(change(NEW_PASSWORD, 'fake-wrong-password'));

      expect(auditLog.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_LOCKED,
          reason: 'lockStarted',
          actorId: FAKE_ID,
        }),
      );
    });

    it('answers the same 400 while locked without checking the password or counting the attempt', async () => {
      repository.findByIdWithSecret.mockResolvedValue(
        buildSecretRecord({ lockedUntil: new Date(FAKE_CLOCK_START.getTime() + 60_000) }),
      );

      const error = await errorOf(change());

      expect(error).toMatchObject({ code: 'CURRENT_PASSWORD_INCORRECT', status: 400 });
      expect(hasher.verify).not.toHaveBeenCalled();
      expect(hasher.verifyDummy).toHaveBeenCalledWith(CURRENT_PASSWORD);
      expect(usersService.registerFailedLogin).not.toHaveBeenCalled();
      expect(auditLog.record).toHaveBeenCalledWith(expect.objectContaining({ reason: 'attemptWhileLocked' }));
    });

    it('checks the password again once the lock is over', async () => {
      repository.findByIdWithSecret.mockResolvedValue(buildSecretRecord({ lockedUntil: FAKE_CLOCK_START }));

      await change();

      expect(hasher.verify).toHaveBeenCalledWith(FAKE_HASH, CURRENT_PASSWORD);
    });

    it('answers 400 CURRENT_PASSWORD_INCORRECT for an account without a password, spending the decoy time', async () => {
      const { passwordHash: _omitted, ...withoutHash } = buildSecretRecord();
      repository.findByIdWithSecret.mockResolvedValue(withoutHash);

      const error = await errorOf(change());

      expect(error).toMatchObject({ code: 'CURRENT_PASSWORD_INCORRECT' });
      expect(hasher.verifyDummy).toHaveBeenCalledTimes(1);
      expect(auditLog.record).toHaveBeenCalledWith(expect.objectContaining({ reason: 'noPassword' }));
    });

    it('rejects a new password equal to the email before checking the current one', async () => {
      const error = await errorOf(change(' USER@example.test '));

      expect(error).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'newPassword', constraints: ['differsFromEmail'] }] },
      });
      expect(hasher.verify).not.toHaveBeenCalled();
      expect(usersService.registerFailedLogin).not.toHaveBeenCalled();
    });

    it('rejects a new password equal to the current one with differsFromCurrent, without hashing it', async () => {
      const error = await errorOf(change(CURRENT_PASSWORD));

      expect(error).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'newPassword', constraints: ['differsFromCurrent'] }] },
      });
      expect(hasher.hash).not.toHaveBeenCalled();
    });

    it('answers 401 UNAUTHENTICATED when the account vanished before the change', async () => {
      repository.findByIdWithSecret.mockResolvedValue(null);

      expect(await errorOf(change())).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
    });

    it('stores the hash only for the token version read before verifying the current password', async () => {
      repository.findByIdWithSecret.mockResolvedValue(buildSecretRecord({ tokenVersion: 4 }));

      await change();

      expect(repository.setPassword).toHaveBeenCalledWith(FAKE_ID, NEW_HASH, 4, FAKE_SESSION);
    });

    it('answers 409 PASSWORD_CHANGE_CONFLICT when another change won the race, without revoking, auditing success or issuing a session', async () => {
      repository.setPassword.mockResolvedValue(null);

      const error = await errorOf(change());

      expect(error).toMatchObject({ code: 'PASSWORD_CHANGE_CONFLICT', status: 409 });
      expect(refreshTokens.revokeAllOfUser).not.toHaveBeenCalled();
      expect(refreshTokens.issue).not.toHaveBeenCalled();
      expect(accessTokens.sign).not.toHaveBeenCalled();
      expect(auditLog.record).toHaveBeenCalledTimes(1);
      expect(auditLog.record).toHaveBeenCalledWith({
        action: CORE_AUDIT_ACTIONS.AUTH_PASSWORD_CHANGE_FAILED,
        actorType: 'user',
        actorId: FAKE_ID,
        entityType: 'user',
        entityId: FAKE_ID,
        reason: 'concurrentChange',
        requestId: 'fake-request',
      });
    });

    it('records the conflict outside the transaction, after it ended', async () => {
      repository.setPassword.mockResolvedValue(null);

      await errorOf(change());

      expect(auditLog.record.mock.calls[0]).toHaveLength(1);
    });

    it('compares with the version it read on every run of a retried transaction', async () => {
      attempts = 2;
      repository.findByIdWithSecret.mockResolvedValue(buildSecretRecord({ tokenVersion: 7 }));

      await change();

      expect(repository.setPassword.mock.calls.map((call) => call[2])).toEqual([7, 7]);
      expect(repository.findByIdWithSecret).toHaveBeenCalledTimes(1);
    });

    it('answers 409 when a retried run finds that another change won in between', async () => {
      attempts = 2;
      repository.setPassword.mockResolvedValueOnce(buildRecord({ tokenVersion: 1 })).mockResolvedValueOnce(null);

      const error = await errorOf(change());

      expect(error).toMatchObject({ code: 'PASSWORD_CHANGE_CONFLICT' });
      expect(accessTokens.sign).not.toHaveBeenCalled();
    });
  });
});
