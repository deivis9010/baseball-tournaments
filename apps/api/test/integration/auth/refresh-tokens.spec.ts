import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { AppError } from '../../../src/common/errors/app-error';
import { Clock } from '../../../src/common/time/clock';
import { ClockModule } from '../../../src/common/time/clock.module';
import { AuditLog } from '../../../src/core/audit-log/schemas/audit-log.schema';
import { AuthTokensModule } from '../../../src/core/auth/auth-tokens.module';
import {
  hashRefreshToken,
  REFRESH_REUSE_GRACE_MS,
  RefreshTokenService,
} from '../../../src/core/auth/refresh-token.service';
import { RefreshToken } from '../../../src/core/auth/schemas/refresh-token.schema';
import { AppConfigModule } from '../../../src/core/config/config.module';
import { DatabaseModule } from '../../../src/core/database/database.module';
import { FakeClock } from '../../helpers/fake-clock';

const MS_PER_DAY = 86_400_000;
/** The test config: idle 7 days, absolute 30 days. */
const IDLE_DAYS = 7;
const MAX_DAYS = 30;

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

function newUserId(): string {
  return new Types.ObjectId().toHexString();
}

describe('Refresh tokens (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let refreshTokenModel: Model<RefreshToken>;
  let auditLogModel: Model<AuditLog>;
  let clock: FakeClock;
  let service: RefreshTokenService;

  beforeAll(async () => {
    clock = new FakeClock();
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, AuthTokensModule],
    })
      .overrideProvider(Clock)
      .useValue(clock)
      .compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    refreshTokenModel = moduleRef.get<Model<RefreshToken>>(getModelToken(RefreshToken.name));
    auditLogModel = moduleRef.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    service = moduleRef.get(RefreshTokenService);
    // Collections and indexes exist before any transaction writes to them.
    await Promise.all([refreshTokenModel.syncIndexes(), auditLogModel.syncIndexes()]);
  });

  beforeEach(async () => {
    clock.set(new Date('2026-01-15T12:00:00.000Z'));
    await Promise.all([refreshTokenModel.deleteMany({}), auditLogModel.collection.deleteMany({})]);
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  async function expectUnauthenticated(promise: Promise<unknown>): Promise<void> {
    const error = await errorOf(promise);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
  }

  describe('indexes', () => {
    it('has the unique hash, TTL, user and family indexes', async () => {
      const indexes = await refreshTokenModel.listIndexes();

      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: { tokenHash: 1 }, unique: true }),
          expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
          expect.objectContaining({ key: { userId: 1 } }),
          expect.objectContaining({ key: { familyId: 1 } }),
        ]),
      );
    });

    it('rejects an undeclared key', () => {
      const data = {
        userId: newUserId(),
        familyId: newUserId(),
        tokenHash: hashRefreshToken('x'),
        expiresAt: clock.now(),
        familyExpiresAt: clock.now(),
        plaintext: 'leak',
      };

      expect(() => new refreshTokenModel(data)).toThrow(expect.objectContaining({ name: 'StrictModeError' }));
    });
  });

  describe('issue', () => {
    it('returns a 256-bit base64url token and stores only its hash, with the idle and absolute limits', async () => {
      const userId = newUserId();

      const issued = await service.issue(userId);

      const stored = await refreshTokenModel.find().lean().exec();
      expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(issued.maxAgeSeconds).toBe(IDLE_DAYS * 86_400);
      expect(issued.expiresAt).toEqual(new Date(clock.now().getTime() + IDLE_DAYS * MS_PER_DAY));
      expect(stored).toHaveLength(1);
      expect(stored[0]).not.toHaveProperty('__v');
      expect(stored[0]).toMatchObject({
        tokenHash: hashRefreshToken(issued.token),
        familyExpiresAt: new Date(clock.now().getTime() + MAX_DAYS * MS_PER_DAY),
      });
      expect(stored[0]?.userId.toHexString()).toBe(userId);
      expect(stored[0]?.familyId.toHexString()).toBe(issued.familyId);
      expect(JSON.stringify(stored)).not.toContain(issued.token);
    });

    it('starts a new family on every call', async () => {
      const userId = newUserId();

      const first = await service.issue(userId);
      const second = await service.issue(userId);

      expect(first.familyId).not.toBe(second.familyId);
      expect(first.token).not.toBe(second.token);
    });
  });

  describe('rotate', () => {
    it('exchanges a token for a new one of the same family and marks the old one rotated', async () => {
      const userId = newUserId();
      const issued = await service.issue(userId);
      clock.advanceMs(MS_PER_DAY);

      const rotated = await service.rotate(issued.token);

      const old = await refreshTokenModel
        .findOne({ tokenHash: hashRefreshToken(issued.token) })
        .lean()
        .exec();
      const next = await refreshTokenModel
        .findOne({ tokenHash: hashRefreshToken(rotated.token) })
        .lean()
        .exec();
      expect(rotated).toMatchObject({ userId, familyId: issued.familyId });
      expect(rotated.token).not.toBe(issued.token);
      expect(old?.rotatedAt).toEqual(clock.now());
      expect(next?.familyExpiresAt).toEqual(old?.familyExpiresAt);
      expect(next?.expiresAt).toEqual(new Date(clock.now().getTime() + IDLE_DAYS * MS_PER_DAY));
    });

    it('asks the account check with the claimed account and a session, then rotates when it agrees', async () => {
      const userId = newUserId();
      const issued = await service.issue(userId);
      const asked: { userId: string; hasSession: boolean }[] = [];

      const rotated = await service.rotate(issued.token, {}, (checkedUserId, session) => {
        asked.push({ userId: checkedUserId, hasSession: session.inTransaction() });
        return Promise.resolve(true);
      });

      expect(asked.at(-1)).toEqual({ userId, hasSession: true });
      expect(rotated.familyId).toBe(issued.familyId);
      expect(await refreshTokenModel.countDocuments({ familyId: issued.familyId }).exec()).toBe(2);
    });

    it('revokes the family and stores no new token when the account check refuses', async () => {
      const issued = await service.issue(newUserId());

      await expectUnauthenticated(service.rotate(issued.token, {}, () => Promise.resolve(false)));

      const tokens = await refreshTokenModel.find({ familyId: issued.familyId }).lean().exec();
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.revokedAt).toEqual(clock.now());
      expect(tokens[0]?.rotatedAt).toEqual(clock.now());
    });

    it('rolls the claim back when the account check throws, leaving the token usable', async () => {
      const issued = await service.issue(newUserId());

      const error = await errorOf(service.rotate(issued.token, {}, () => Promise.reject(new Error('fake failure'))));
      const retried = await service.rotate(issued.token);

      expect(error).toMatchObject({ message: 'fake failure' });
      expect(retried.familyId).toBe(issued.familyId);
    });

    it('lets exactly one of two parallel rotations of the same token succeed', async () => {
      const issued = await service.issue(newUserId());

      const results = await Promise.allSettled([service.rotate(issued.token), service.rotate(issued.token)]);

      const fulfilled = results.filter((result) => result.status === 'fulfilled');
      const rejected = results.filter((result) => result.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
      expect(await refreshTokenModel.countDocuments({ familyId: issued.familyId }).exec()).toBe(2);
      expect(await refreshTokenModel.collection.countDocuments({ revokedAt: { $exists: true } })).toBe(0);
    });

    it('answers 401 without revoking when the old token comes back within the grace period', async () => {
      const issued = await service.issue(newUserId());
      const rotated = await service.rotate(issued.token);
      clock.advanceMs(REFRESH_REUSE_GRACE_MS - 1);

      await expectUnauthenticated(service.rotate(issued.token));

      expect(await refreshTokenModel.collection.countDocuments({ revokedAt: { $exists: true } })).toBe(0);
      expect(await auditLogModel.countDocuments().exec()).toBe(0);
      expect((await service.rotate(rotated.token)).familyId).toBe(issued.familyId);
    });

    it('revokes the whole family and records the reuse when the old token comes back after the grace period', async () => {
      const userId = newUserId();
      const issued = await service.issue(userId);
      const rotated = await service.rotate(issued.token);
      clock.advanceMs(REFRESH_REUSE_GRACE_MS);

      await expectUnauthenticated(service.rotate(issued.token, { requestId: 'fake-request-0001' }));

      const entries = await auditLogModel.find().lean().exec();
      expect(await refreshTokenModel.countDocuments({ familyId: issued.familyId, revokedAt: null }).exec()).toBe(0);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: 'auth.refresh.reuseDetected',
        actorType: 'user',
        entityType: 'refreshTokenFamily',
        reason: 'refreshReuse',
        requestId: 'fake-request-0001',
      });
      expect(entries[0]?.actorId?.toHexString()).toBe(userId);
      expect(entries[0]?.entityId?.toHexString()).toBe(issued.familyId);
      await expectUnauthenticated(service.rotate(rotated.token));
    });

    it('does not revoke other families of the account on a reuse', async () => {
      const userId = newUserId();
      const stolen = await service.issue(userId);
      const other = await service.issue(userId);
      await service.rotate(stolen.token);
      clock.advanceMs(REFRESH_REUSE_GRACE_MS);

      await expectUnauthenticated(service.rotate(stolen.token));

      expect((await service.rotate(other.token)).familyId).toBe(other.familyId);
    });

    it('records nothing new when a token of an already revoked family comes back', async () => {
      const issued = await service.issue(newUserId());
      await service.rotate(issued.token);
      clock.advanceMs(REFRESH_REUSE_GRACE_MS);
      await expectUnauthenticated(service.rotate(issued.token));

      await expectUnauthenticated(service.rotate(issued.token));

      expect(await auditLogModel.countDocuments().exec()).toBe(1);
    });

    it('answers 401 once the idle limit has passed', async () => {
      const issued = await service.issue(newUserId());
      clock.advanceMs(IDLE_DAYS * MS_PER_DAY);

      await expectUnauthenticated(service.rotate(issued.token));
    });

    it('answers 401 once the absolute limit has passed, even when used every day', async () => {
      let token = (await service.issue(newUserId())).token;
      for (let day = 0; day < MAX_DAYS - 1; day += 1) {
        clock.advanceMs(MS_PER_DAY);
        token = (await service.rotate(token)).token;
      }
      clock.advanceMs(MS_PER_DAY);

      await expectUnauthenticated(service.rotate(token));
    });

    it('never gives a token an idle limit past the absolute limit of its family', async () => {
      const issued = await service.issue(newUserId());
      clock.advanceMs((MAX_DAYS - 1) * MS_PER_DAY);
      const issuedExpiry = await refreshTokenModel
        .findOne({ tokenHash: hashRefreshToken(issued.token) })
        .lean()
        .exec();
      expect(issuedExpiry).not.toBeNull();
      // The first token's idle limit has passed by now; give it a fresh one to reach the end of the family.
      await refreshTokenModel
        .updateOne(
          { tokenHash: hashRefreshToken(issued.token) },
          { $set: { expiresAt: issuedExpiry?.familyExpiresAt } },
        )
        .exec();

      const rotated = await service.rotate(issued.token);

      expect(rotated.expiresAt).toEqual(issuedExpiry?.familyExpiresAt);
      expect(rotated.maxAgeSeconds).toBe(86_400);
    });

    it('answers 401 past the absolute limit even when the stored idle limit is later', async () => {
      const issued = await service.issue(newUserId());
      const tokenHash = hashRefreshToken(issued.token);
      const stored = await refreshTokenModel.findOne({ tokenHash }).lean().exec();
      const familyExpiresAt = stored?.familyExpiresAt ?? clock.now();
      // Only the absolute limit stops this token: its idle limit is pushed a day past the family's.
      await refreshTokenModel
        .updateOne({ tokenHash }, { $set: { expiresAt: new Date(familyExpiresAt.getTime() + MS_PER_DAY) } })
        .exec();
      clock.set(familyExpiresAt);

      await expectUnauthenticated(service.rotate(issued.token));

      const after = await refreshTokenModel.findOne({ tokenHash }).lean().exec();
      expect(after?.rotatedAt).toBeUndefined();
      expect(await refreshTokenModel.countDocuments({ familyId: issued.familyId }).exec()).toBe(1);
    });

    it.each(['', 'short', 'a'.repeat(44), `${'a'.repeat(42)}=`])(
      'answers 401 for the malformed token %j',
      async (token) => {
        await expectUnauthenticated(service.rotate(token));
      },
    );

    it('answers 401 for an unknown token', async () => {
      await expectUnauthenticated(service.rotate('A'.repeat(43)));
    });
  });

  describe('revocation', () => {
    it('revokes a family on logout and makes its token unusable', async () => {
      const issued = await service.issue(newUserId());
      const family = await service.findFamilyOf(issued.token);

      const revoked = await service.revokeFamily(family?.familyId ?? '');

      expect(revoked).toBe(1);
      await expectUnauthenticated(service.rotate(issued.token));
    });

    it('finds the family and account of a token, and nothing for an unknown or malformed one', async () => {
      const userId = newUserId();
      const issued = await service.issue(userId);

      expect(await service.findFamilyOf(issued.token)).toEqual({ familyId: issued.familyId, userId });
      expect(await service.findFamilyOf('A'.repeat(43))).toBeNull();
      expect(await service.findFamilyOf('not a token')).toBeNull();
    });

    it('revokes every family of the account and no other account', async () => {
      const userId = newUserId();
      const first = await service.issue(userId);
      const second = await service.issue(userId);
      const someoneElse = await service.issue(newUserId());

      const revoked = await service.revokeAllOfUser(userId);

      expect(revoked).toBe(2);
      await expectUnauthenticated(service.rotate(first.token));
      await expectUnauthenticated(service.rotate(second.token));
      expect((await service.rotate(someoneElse.token)).familyId).toBe(someoneElse.familyId);
    });

    it.each(['', 'not-an-object-id', '{"$ne":null}'])('revokes nothing for the non-ObjectId id %p', async (id) => {
      const issued = await service.issue(newUserId());

      const revoked = [await service.revokeFamily(id), await service.revokeAllOfUser(id)];

      expect(revoked).toEqual([0, 0]);
      expect((await service.rotate(issued.token)).familyId).toBe(issued.familyId);
    });
  });
});
