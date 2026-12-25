import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { AppError } from '../../../../src/common/errors/app-error';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import { PasswordSetupService } from '../../../../src/core/auth/password-setup.service';
import { RefreshTokenService } from '../../../../src/core/auth/refresh-token.service';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { PlatformLocksRepository } from '../../../../src/core/users/platform-locks.repository';
import { UserAdministrationService } from '../../../../src/core/users/user-administration.service';
import { UsersRepository } from '../../../../src/core/users/users.repository';
import { UsersService } from '../../../../src/core/users/users.service';
import type { UserRecord } from '../../../../src/core/users/users.types';

const TARGET_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a7c';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID } };
/** The transaction runner below passes this object as the session; nothing reads it. */
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;

function buildRecord(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: TARGET_ID,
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

type UsersPort = Pick<UsersRepository, 'findById' | 'setStatus' | 'countActiveWithPlatformRoleExcept'>;
type LocksPort = Pick<PlatformLocksRepository, 'ensure' | 'acquire'>;

async function errorOf(operation: Promise<unknown>): Promise<unknown> {
  return operation.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('UserAdministrationService.setStatus', () => {
  let users: jest.Mocked<UsersPort>;
  let locks: jest.Mocked<LocksPort>;
  let auditLog: { record: jest.Mock<AuditLogService['record']> };
  let passwordSetup: { deleteUnusedOfUser: jest.Mock<PasswordSetupService['deleteUnusedOfUser']> };
  let refreshTokens: { revokeAllOfUser: jest.Mock<RefreshTokenService['revokeAllOfUser']> };
  let service: UserAdministrationService;

  function givenTarget(record: UserRecord | null, otherActiveSuperAdmins = 0): void {
    users.findById.mockResolvedValue(record);
    users.countActiveWithPlatformRoleExcept.mockResolvedValue(otherActiveSuperAdmins);
  }

  beforeEach(async () => {
    users = {
      findById: jest.fn<UsersPort['findById']>(),
      setStatus: jest.fn<UsersPort['setStatus']>((_id, status) => Promise.resolve(buildRecord({ status }))),
      countActiveWithPlatformRoleExcept: jest.fn<UsersPort['countActiveWithPlatformRoleExcept']>(),
    };
    locks = {
      ensure: jest.fn<LocksPort['ensure']>(() => Promise.resolve()),
      acquire: jest.fn<LocksPort['acquire']>(() => Promise.resolve(true)),
    };
    auditLog = { record: jest.fn<AuditLogService['record']>() };
    passwordSetup = {
      deleteUnusedOfUser: jest.fn<PasswordSetupService['deleteUnusedOfUser']>(() => Promise.resolve(0)),
    };
    refreshTokens = { revokeAllOfUser: jest.fn<RefreshTokenService['revokeAllOfUser']>(() => Promise.resolve(0)) };
    const transactions: Pick<TransactionRunner, 'run'> = { run: (work) => work(FAKE_SESSION) };
    const moduleRef = await Test.createTestingModule({
      providers: [
        UserAdministrationService,
        { provide: UsersRepository, useValue: users },
        { provide: PlatformLocksRepository, useValue: locks },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
        { provide: UsersService, useValue: {} },
        { provide: PasswordSetupService, useValue: passwordSetup },
        { provide: RefreshTokenService, useValue: refreshTokens },
      ],
    }).compile();
    service = moduleRef.get(UserAdministrationService);
  });

  it('refuses to deactivate the last active super admin with 409 LAST_SUPER_ADMIN, writing nothing', async () => {
    givenTarget(buildRecord({ platformRoles: ['superAdmin'] }), 0);

    const error = await errorOf(service.setStatus(TARGET_ID, 'inactive', CONTEXT));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'LAST_SUPER_ADMIN', status: 409 });
    expect(users.setStatus).not.toHaveBeenCalled();
  });

  it('records the refusal outside the transaction, with the admin as actor and the target as entity', async () => {
    givenTarget(buildRecord({ platformRoles: ['superAdmin'] }), 0);

    await errorOf(service.setStatus(TARGET_ID, 'inactive', { ...CONTEXT, requestId: 'fake-request' }));

    expect(auditLog.record).toHaveBeenCalledTimes(1);
    expect(auditLog.record).toHaveBeenCalledWith({
      action: 'user.statusChange.failed',
      actorType: 'user',
      actorId: ACTOR_ID,
      entityType: 'user',
      entityId: TARGET_ID,
      reason: 'lastSuperAdmin',
      requestId: 'fake-request',
    });
  });

  it('takes the shared lock before counting the other active super admins', async () => {
    givenTarget(buildRecord({ platformRoles: ['superAdmin'] }), 1);

    await service.setStatus(TARGET_ID, 'inactive', CONTEXT);

    expect(locks.ensure).toHaveBeenCalledWith('activeSuperAdmins');
    expect(locks.acquire).toHaveBeenCalledWith('activeSuperAdmins', FAKE_SESSION);
    const [acquireOrder] = locks.acquire.mock.invocationCallOrder;
    const [countOrder] = users.countActiveWithPlatformRoleExcept.mock.invocationCallOrder;
    expect(acquireOrder).toBeLessThan(countOrder ?? 0);
    expect(users.countActiveWithPlatformRoleExcept).toHaveBeenCalledWith('superAdmin', TARGET_ID, FAKE_SESSION);
  });

  it('deactivates a super admin while another active super admin remains', async () => {
    givenTarget(buildRecord({ platformRoles: ['superAdmin'] }), 1);

    const result = await service.setStatus(TARGET_ID, 'inactive', CONTEXT);

    expect(result.status).toBe('inactive');
  });

  it('revokes the sessions and the unused setup links of a deactivated account in the transaction', async () => {
    givenTarget(buildRecord(), 0);

    await service.setStatus(TARGET_ID, 'inactive', CONTEXT);

    expect(refreshTokens.revokeAllOfUser).toHaveBeenCalledWith(TARGET_ID, FAKE_SESSION);
    expect(passwordSetup.deleteUnusedOfUser).toHaveBeenCalledWith(TARGET_ID, FAKE_SESSION);
  });

  it('deactivates an account without platform roles without taking the lock', async () => {
    givenTarget(buildRecord(), 0);

    const result = await service.setStatus(TARGET_ID, 'inactive', CONTEXT);

    expect(result.status).toBe('inactive');
    expect(locks.acquire).not.toHaveBeenCalled();
  });

  it('treats deactivating an inactive account as a no-op: no write, no revocation, no audit', async () => {
    const current = buildRecord({ platformRoles: ['superAdmin'], status: 'inactive', tokenVersion: 3 });
    givenTarget(current, 0);

    const result = await service.setStatus(TARGET_ID, 'inactive', CONTEXT);

    expect(result).toBe(current);
    expect(users.setStatus).not.toHaveBeenCalled();
    expect(locks.acquire).not.toHaveBeenCalled();
    expect(refreshTokens.revokeAllOfUser).not.toHaveBeenCalled();
    expect(passwordSetup.deleteUnusedOfUser).not.toHaveBeenCalled();
    expect(auditLog.record).not.toHaveBeenCalled();
  });

  it('treats activating an active account as a no-op: no write, no audit', async () => {
    const current = buildRecord();
    givenTarget(current, 0);

    const result = await service.setStatus(TARGET_ID, 'active', CONTEXT);

    expect(result).toBe(current);
    expect(users.setStatus).not.toHaveBeenCalled();
    expect(auditLog.record).not.toHaveBeenCalled();
  });

  it('activates the last super admin without taking the lock', async () => {
    givenTarget(buildRecord({ platformRoles: ['superAdmin'], status: 'inactive' }), 0);

    const result = await service.setStatus(TARGET_ID, 'active', CONTEXT);

    expect(result.status).toBe('active');
    expect(locks.ensure).not.toHaveBeenCalled();
    expect(locks.acquire).not.toHaveBeenCalled();
  });

  it('answers 404 USER_NOT_FOUND for a missing account, writing nothing', async () => {
    givenTarget(null);

    const error = await errorOf(service.setStatus(TARGET_ID, 'inactive', CONTEXT));

    expect(error).toMatchObject({ code: 'USER_NOT_FOUND', status: 404 });
    expect(users.setStatus).not.toHaveBeenCalled();
    expect(auditLog.record).not.toHaveBeenCalled();
  });

  it('answers 404 USER_NOT_FOUND when the account vanishes before the write', async () => {
    givenTarget(buildRecord());
    users.setStatus.mockResolvedValue(null);

    const error = await errorOf(service.setStatus(TARGET_ID, 'inactive', CONTEXT));

    expect(error).toMatchObject({ code: 'USER_NOT_FOUND', status: 404 });
  });

  it('fails closed when the lock document is missing', async () => {
    givenTarget(buildRecord({ platformRoles: ['superAdmin'] }), 1);
    locks.acquire.mockResolvedValue(false);

    const error = await errorOf(service.setStatus(TARGET_ID, 'inactive', CONTEXT));

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(AppError);
    expect(users.setStatus).not.toHaveBeenCalled();
  });
});

describe('UserAdministrationService.listUsers', () => {
  let findPage: jest.Mock<UsersRepository['findPage']>;
  let auditLog: { record: jest.Mock<AuditLogService['record']> };
  let service: UserAdministrationService;

  beforeEach(async () => {
    findPage = jest.fn<UsersRepository['findPage']>(() => Promise.resolve({ items: [buildRecord()], total: 41 }));
    auditLog = { record: jest.fn<AuditLogService['record']>() };
    const moduleRef = await Test.createTestingModule({
      providers: [
        UserAdministrationService,
        { provide: UsersRepository, useValue: { findPage } },
        { provide: AuditLogService, useValue: auditLog },
        { provide: PlatformLocksRepository, useValue: {} },
        { provide: TransactionRunner, useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: PasswordSetupService, useValue: {} },
        { provide: RefreshTokenService, useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(UserAdministrationService);
  });

  it('answers the page of the repository with the requested page and limit', async () => {
    const result = await service.listUsers({ page: 3, limit: 20 });

    expect(result).toEqual({ items: [buildRecord()], total: 41, page: 3, limit: 20 });
    expect(findPage).toHaveBeenCalledWith({ page: 3, limit: 20 }, undefined);
  });

  it('passes the email prefix to the repository and audits nothing', async () => {
    await service.listUsers({ page: 1, limit: 20 }, { emailPrefix: 'ana' });

    expect(findPage).toHaveBeenCalledWith({ page: 1, limit: 20 }, 'ana');
    expect(auditLog.record).not.toHaveBeenCalled();
  });
});
