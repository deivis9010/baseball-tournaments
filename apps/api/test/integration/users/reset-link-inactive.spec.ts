import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { ClockModule } from '../../../src/common/time/clock.module';
import type { AuditContext } from '../../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../../src/core/audit-log/schemas/audit-log.schema';
import { PasswordSetupToken } from '../../../src/core/auth/schemas/password-setup-token.schema';
import { RefreshToken } from '../../../src/core/auth/schemas/refresh-token.schema';
import { AppConfigModule } from '../../../src/core/config/config.module';
import { DatabaseModule } from '../../../src/core/database/database.module';
import { PlatformLock } from '../../../src/core/users/schemas/platform-lock.schema';
import { User, type UserStored } from '../../../src/core/users/schemas/user.schema';
import { UserAdministrationModule } from '../../../src/core/users/user-administration.module';
import { UserAdministrationService } from '../../../src/core/users/user-administration.service';
import { UsersRepository } from '../../../src/core/users/users.repository';
import type { UserRecord } from '../../../src/core/users/users.types';
import { buildUserInput } from '../../builders/user.builder';

const CONTEXT: AuditContext = { actor: { type: 'system' } };

interface Gate {
  /** Resolves once the gated read has returned (its transaction snapshot exists). */
  readonly reached: Promise<void>;
  readonly release: () => void;
}

describe('Reset link of an inactive account (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let userModel: Model<User>;
  let tokenModel: Model<PasswordSetupToken>;
  let users: UsersRepository;
  let service: UserAdministrationService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, UserAdministrationModule],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    userModel = moduleRef.get<Model<User>>(getModelToken(User.name));
    tokenModel = moduleRef.get<Model<PasswordSetupToken>>(getModelToken(PasswordSetupToken.name));
    users = moduleRef.get(UsersRepository);
    service = moduleRef.get(UserAdministrationService);
    // Collections exist before any transaction writes to them.
    await Promise.all(
      [User.name, PlatformLock.name, RefreshToken.name, PasswordSetupToken.name, AuditLog.name].map((name) =>
        moduleRef.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );
  });

  beforeEach(async () => {
    await Promise.all([userModel.deleteMany({}), tokenModel.deleteMany({})]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  const createAccount = (): Promise<UserRecord> => users.create(buildUserInput());
  const unusedLinksOf = (id: string): Promise<number> =>
    tokenModel.countDocuments({ userId: new Types.ObjectId(id), usedAt: null }).exec();

  /** Holds the next `findById` right after it read, until `release`; the later calls run freely. */
  function gateNextRead(): Gate {
    const original = users.findById.bind(users);
    let reached = (): void => undefined;
    let release = (): void => undefined;
    const reachedPromise = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    jest.spyOn(users, 'findById').mockImplementationOnce(async (id, session) => {
      const found = await original(id, session);
      reached();
      await released;
      return found;
    });
    return { reached: reachedPromise, release };
  }

  it('increases the internal revision when issuing a link and leaves updatedAt unchanged', async () => {
    const account = await createAccount();
    const before = await userModel.findById(account.id).lean<UserStored>().exec();

    await service.createResetLink(account.id, CONTEXT);

    const after = await userModel.findById(account.id).lean<UserStored>().exec();
    expect(before?.revision).toBe(0);
    expect(after?.revision).toBe(1);
    expect(after?.updatedAt).toEqual(before?.updatedAt);
  });

  it('creates the revision of an account stored before the field existed', async () => {
    const account = await createAccount();
    await userModel.collection.updateOne({ _id: new Types.ObjectId(account.id) }, { $unset: { revision: '' } });

    await service.createResetLink(account.id, CONTEXT);

    expect((await userModel.findById(account.id).lean<UserStored>().exec())?.revision).toBe(1);
  });

  it('deactivates and reactivates an account stored before the revision existed', async () => {
    const account = await createAccount();
    await userModel.collection.updateOne({ _id: new Types.ObjectId(account.id) }, { $unset: { revision: '' } });

    const deactivated = await service.setStatus(account.id, 'inactive', CONTEXT);
    const reactivated = await service.setStatus(account.id, 'active', CONTEXT);

    expect(deactivated.status).toBe('inactive');
    expect(reactivated.status).toBe('active');
    expect((await userModel.findById(account.id).lean<UserStored>().exec())?.revision).toBeUndefined();
  });

  it('keeps the revision out of the account record', async () => {
    const account = await createAccount();

    await service.createResetLink(account.id, CONTEXT);

    expect(Object.keys((await users.findById(account.id)) ?? {})).not.toContain('revision');
  });

  it('refuses a link with 409 USER_INACTIVE and creates no token', async () => {
    const account = await createAccount();
    await service.setStatus(account.id, 'inactive', CONTEXT);

    const error = await service.createResetLink(account.id, CONTEXT).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: 'USER_INACTIVE', status: 409 });
    expect(await tokenModel.countDocuments({}).exec()).toBe(0);
  });

  it('refuses the link when a deactivation commits after the link read the account active', async () => {
    const account = await createAccount();
    const gate = gateNextRead();

    const issuing = service.createResetLink(account.id, CONTEXT).catch((caught: unknown) => caught);
    await gate.reached;
    await service.setStatus(account.id, 'inactive', CONTEXT);
    gate.release();

    expect(await issuing).toMatchObject({ code: 'USER_INACTIVE', status: 409 });
    expect(await unusedLinksOf(account.id)).toBe(0);
  });

  it('voids the link when it commits after the deactivation read the account', async () => {
    const account = await createAccount();
    const gate = gateNextRead();

    const deactivating = service.setStatus(account.id, 'inactive', CONTEXT);
    await gate.reached;
    const link = await service.createResetLink(account.id, CONTEXT);
    gate.release();
    const deactivated = await deactivating;

    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(deactivated.status).toBe('inactive');
    expect(await unusedLinksOf(account.id)).toBe(0);
  });
});
