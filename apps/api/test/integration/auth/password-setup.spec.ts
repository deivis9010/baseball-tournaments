import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Connection, Model } from 'mongoose';
import { AppError } from '../../../src/common/errors/app-error';
import { Clock } from '../../../src/common/time/clock';
import { ClockModule } from '../../../src/common/time/clock.module';
import { CORE_AUDIT_ACTIONS } from '../../../src/core/audit-log/audit-actions';
import { AuditLog } from '../../../src/core/audit-log/schemas/audit-log.schema';
import { AuthModule } from '../../../src/core/auth/auth.module';
import {
  hashPasswordSetupToken,
  PASSWORD_SETUP_LINK_TTL_MS,
  PasswordSetupService,
} from '../../../src/core/auth/password-setup.service';
import { PASSWORD_SETUP_PURPOSES } from '../../../src/core/auth/password-setup.types';
import { PasswordSetupTokensRepository } from '../../../src/core/auth/password-setup-tokens.repository';
import { RefreshToken } from '../../../src/core/auth/schemas/refresh-token.schema';
import { PasswordSetupToken } from '../../../src/core/auth/schemas/password-setup-token.schema';
import { AppConfigModule } from '../../../src/core/config/config.module';
import { DatabaseModule } from '../../../src/core/database/database.module';
import { User } from '../../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../../src/core/users/users.repository';
import { buildUserInput } from '../../builders/user.builder';
import { FakeClock } from '../../helpers/fake-clock';

const NEW_PASSWORD = 'fake-new-password-for-tests-6';
const OTHER_PASSWORD = 'fake-other-password-for-tests-7';

describe('Password setup links (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let tokenModel: Model<PasswordSetupToken>;
  let clock: FakeClock;
  let service: PasswordSetupService;
  let repository: PasswordSetupTokensRepository;
  let users: UsersRepository;

  beforeAll(async () => {
    clock = new FakeClock(new Date());
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, AuthModule],
    })
      .overrideProvider(Clock)
      .useValue(clock)
      .compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    tokenModel = moduleRef.get<Model<PasswordSetupToken>>(getModelToken(PasswordSetupToken.name));
    service = moduleRef.get(PasswordSetupService);
    repository = moduleRef.get(PasswordSetupTokensRepository);
    users = moduleRef.get(UsersRepository);
    // Collections and indexes exist before any transaction writes to them.
    await Promise.all(
      [PasswordSetupToken.name, User.name, RefreshToken.name, AuditLog.name].map((name) =>
        moduleRef.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );
  });

  beforeEach(async () => {
    // The real time: the TTL index works with the real clock.
    clock.set(new Date());
    await tokenModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('indexes', () => {
    it('has the unique hash, TTL and user indexes', async () => {
      const indexes = await tokenModel.listIndexes();

      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: { tokenHash: 1 }, unique: true }),
          expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
          expect.objectContaining({ key: { userId: 1 } }),
        ]),
      );
    });
  });

  describe('issue', () => {
    it('stores only the SHA-256 hash of a 256-bit token, valid for 24 hours', async () => {
      const user = await users.create(buildUserInput());

      const link = await service.issue(user.id, PASSWORD_SETUP_PURPOSES.INVITE);

      const stored = await tokenModel.find({ userId: user.id }).lean().exec();
      expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(link.expiresAt).toEqual(new Date(clock.now().getTime() + PASSWORD_SETUP_LINK_TTL_MS));
      expect(stored).toHaveLength(1);
      expect(stored[0]?.tokenHash).toBe(hashPasswordSetupToken(link.token));
      expect(JSON.stringify(stored)).not.toContain(link.token);
    });
  });

  describe('consume', () => {
    it('lets exactly one of two concurrent consumptions win', async () => {
      const user = await users.create(buildUserInput());
      const { token } = await service.issue(user.id, PASSWORD_SETUP_PURPOSES.RESET);
      const tokenHash = hashPasswordSetupToken(token);
      const now = clock.now();

      const results = await Promise.all([repository.consume(tokenHash, now), repository.consume(tokenHash, now)]);

      expect(results.filter((result) => result !== null)).toHaveLength(1);
    });

    it('does not consume an expired link', async () => {
      const user = await users.create(buildUserInput());
      const link = await service.issue(user.id, PASSWORD_SETUP_PURPOSES.RESET);

      const consumed = await repository.consume(hashPasswordSetupToken(link.token), link.expiresAt);

      expect(consumed).toBeNull();
    });
  });

  describe('resetPassword', () => {
    it('lets exactly one of two concurrent resets with the same link win; the other gets 400', async () => {
      const user = await users.create(buildUserInput());
      const { token } = await service.issue(user.id, PASSWORD_SETUP_PURPOSES.INVITE);

      const results = await Promise.allSettled([
        service.resetPassword({ token, newPassword: NEW_PASSWORD }),
        service.resetPassword({ token, newPassword: OTHER_PASSWORD }),
      ]);

      const fulfilled = results.filter((result) => result.status === 'fulfilled');
      const rejected = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]).toBeInstanceOf(AppError);
      expect(rejected[0]).toMatchObject({ code: 'PASSWORD_SETUP_TOKEN_INVALID', status: 400 });
      expect((await users.findById(user.id))?.tokenVersion).toBe(user.tokenVersion + 1);
    });

    it('leaves the link usable when the account changed in between (409, transaction aborted)', async () => {
      const user = await users.create(buildUserInput());
      const { token } = await service.issue(user.id, PASSWORD_SETUP_PURPOSES.RESET);
      // A concurrent change raised `tokenVersion` after the reset read the account.
      const original = users.findById.bind(users);
      users.findById = async (id, session) => {
        const found = await original(id, session);
        await users.setPassword(user.id, 'fake-hash', user.tokenVersion);
        users.findById = original;
        return found;
      };

      const error = await service
        .resetPassword({ token, newPassword: NEW_PASSWORD })
        .catch((caught: unknown) => caught);

      expect(error).toMatchObject({ code: 'PASSWORD_CHANGE_CONFLICT', status: 409 });
      const stored = await tokenModel
        .findOne({ tokenHash: hashPasswordSetupToken(token) })
        .lean()
        .exec();
      expect(stored?.usedAt).toBeUndefined();
    });

    it('keeps the failure audit entry of a concurrent account change although the transaction aborted', async () => {
      const auditLogModel = moduleRef.get<Model<AuditLog>>(getModelToken(AuditLog.name));
      const user = await users.create(buildUserInput());
      const { token } = await service.issue(user.id, PASSWORD_SETUP_PURPOSES.RESET);
      const original = users.findById.bind(users);
      users.findById = async (id, session) => {
        const found = await original(id, session);
        await users.setPassword(user.id, 'fake-hash', user.tokenVersion);
        users.findById = original;
        return found;
      };

      await service
        .resetPassword({ token, newPassword: NEW_PASSWORD }, { requestId: 'fake-concurrent-change' })
        .catch((caught: unknown) => caught);

      const entries = await auditLogModel.find({ requestId: 'fake-concurrent-change' }).lean().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: CORE_AUDIT_ACTIONS.AUTH_PASSWORD_RESET_FAILED,
        reason: 'concurrentChange',
      });
      expect(entries[0]?.entityId?.toHexString()).toBe(user.id);
    });

    it('never sets a password on an account deactivated after the checks; the account stays inactive', async () => {
      const userModel = moduleRef.get<Model<User>>(getModelToken(User.name));
      const user = await users.create(buildUserInput());
      const { token } = await service.issue(user.id, PASSWORD_SETUP_PURPOSES.INVITE);
      // What a concurrent deactivation commits: the status, `tokenVersion` up and the unused links gone.
      const original = users.findById.bind(users);
      users.findById = async (id, session) => {
        const found = await original(id, session);
        await users.setStatus(user.id, 'inactive');
        await service.deleteUnusedOfUser(user.id);
        users.findById = original;
        return found;
      };

      const error = await service
        .resetPassword({ token, newPassword: NEW_PASSWORD })
        .catch((caught: unknown) => caught);

      expect(error).toMatchObject({ code: 'PASSWORD_SETUP_TOKEN_INVALID', status: 400 });
      const stored = await userModel.findById(user.id).select('+passwordHash').lean().exec();
      expect(stored?.passwordHash).toBeUndefined();
      expect(stored?.status).toBe('inactive');
      expect(stored?.tokenVersion).toBe(user.tokenVersion + 1);
    });

    it('answers 400 and records concurrentUse when another request consumes the link after the checks', async () => {
      const auditLogModel = moduleRef.get<Model<AuditLog>>(getModelToken(AuditLog.name));
      const user = await users.create(buildUserInput());
      const { token } = await service.issue(user.id, PASSWORD_SETUP_PURPOSES.INVITE);
      const original = users.findById.bind(users);
      users.findById = async (id, session) => {
        const found = await original(id, session);
        await repository.consume(hashPasswordSetupToken(token), clock.now());
        users.findById = original;
        return found;
      };

      const error = await service
        .resetPassword({ token, newPassword: NEW_PASSWORD }, { requestId: 'fake-concurrent-use' })
        .catch((caught: unknown) => caught);

      expect(error).toMatchObject({ code: 'PASSWORD_SETUP_TOKEN_INVALID', status: 400 });
      const entries = await auditLogModel.find({ requestId: 'fake-concurrent-use' }).lean().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: CORE_AUDIT_ACTIONS.AUTH_PASSWORD_RESET_FAILED,
        reason: 'concurrentUse',
      });
      expect(entries[0]?.entityId?.toHexString()).toBe(user.id);
      const stored = await users.findById(user.id);
      expect(stored?.tokenVersion).toBe(user.tokenVersion);
    });
  });
});
