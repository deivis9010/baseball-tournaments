import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Connection, Model } from 'mongoose';
import { Clock } from '../../../src/common/time/clock';
import { ClockModule } from '../../../src/common/time/clock.module';
import { CORE_AUDIT_ACTIONS } from '../../../src/core/audit-log/audit-actions';
import { AuditLogModule } from '../../../src/core/audit-log/audit-log.module';
import { AuditLogRepository } from '../../../src/core/audit-log/audit-log.repository';
import { AuditLogService } from '../../../src/core/audit-log/audit-log.service';
import { AuditLog } from '../../../src/core/audit-log/schemas/audit-log.schema';
import { AppConfigModule } from '../../../src/core/config/config.module';
import { DatabaseModule } from '../../../src/core/database/database.module';
import { buildAuditLogEntry, FAKE_ACTOR_ID } from '../../builders/audit-log-entry.builder';
import { FakeClock } from '../../helpers/fake-clock';

const YEAR_MS = 365 * 86_400_000;

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('AuditLog (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let auditLogModel: Model<AuditLog>;
  let repository: AuditLogRepository;
  let service: AuditLogService;
  let clock: FakeClock;

  beforeAll(async () => {
    clock = new FakeClock();
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, AuditLogModule],
    })
      .overrideProvider(Clock)
      .useValue(clock)
      .compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    auditLogModel = moduleRef.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    repository = moduleRef.get(AuditLogRepository);
    service = moduleRef.get(AuditLogService);
    await auditLogModel.syncIndexes();
  });

  beforeEach(async () => {
    // Straight to the collection: the app itself has no way to delete entries.
    await auditLogModel.collection.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('indexes', () => {
    it('has the organization and actor indexes, newest first', async () => {
      const indexes = await auditLogModel.listIndexes();

      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: { organizationId: 1, at: -1 } }),
          expect.objectContaining({ key: { actorId: 1, at: -1 } }),
        ]),
      );
    });

    it('has a TTL index on expiresAt limited to the entries that have one', async () => {
      const indexes = await auditLogModel.listIndexes();

      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: { expiresAt: 1 },
            expireAfterSeconds: 0,
            partialFilterExpression: { expiresAt: { $exists: true } },
          }),
        ]),
      );
    });
  });

  describe('record', () => {
    it('stores an entry and returns it as a plain record', async () => {
      const entry = buildAuditLogEntry({ reason: 'adminRequest' });

      const record = await service.record(entry);

      const stored = await auditLogModel.findById(record.id).lean().exec();
      expect(record).toEqual({ id: record.id, ...entry, at: clock.now() });
      expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
      expect(stored).not.toHaveProperty('__v');
      expect(stored?.actorId?.toHexString()).toBe(FAKE_ACTOR_ID);
    });

    it('sets expiresAt to one year after at on auth entries', async () => {
      const record = await service.record(buildAuditLogEntry({ action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_SUCCEEDED }));

      const stored = await auditLogModel.findById(record.id).lean().exec();
      expect(stored?.at).toEqual(clock.now());
      expect(stored?.expiresAt).toEqual(new Date(clock.now().getTime() + YEAR_MS));
    });

    it('stores no expiresAt on business entries', async () => {
      const record = await service.record(buildAuditLogEntry({ action: CORE_AUDIT_ACTIONS.ORGANIZATION_CREATED }));

      const stored = await auditLogModel.findById(record.id).lean().exec();
      expect(stored).not.toHaveProperty('expiresAt');
      expect(record).not.toHaveProperty('expiresAt');
    });

    it('stores an anonymous entry with nothing identifying', async () => {
      const record = await service.record({
        action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        actorType: 'anonymous',
        entityType: 'session',
      });

      const stored = await auditLogModel.findById(record.id).lean().exec();
      expect(Object.keys(stored ?? {}).sort()).toEqual(['_id', 'action', 'actorType', 'at', 'entityType', 'expiresAt']);
    });

    it('leaves no trace when the transaction aborts', async () => {
      const session = await connection.startSession();

      try {
        session.startTransaction();
        await service.record(buildAuditLogEntry(), session);
        await session.abortTransaction();
      } finally {
        await session.endSession();
      }

      expect(await auditLogModel.countDocuments().exec()).toBe(0);
    });

    it('keeps the entry when the transaction commits', async () => {
      const session = await connection.startSession();

      try {
        await session.withTransaction(async () => {
          await service.record(buildAuditLogEntry(), session);
        });
      } finally {
        await session.endSession();
      }

      expect(await auditLogModel.countDocuments().exec()).toBe(1);
    });

    it('rejects an invalid changedFields entry and writes nothing', async () => {
      const error = await errorOf(service.record(buildAuditLogEntry({ changedFields: ['fake@example.test'] })));

      expect(error).toMatchObject({ name: 'InvalidAuditEntryError', field: 'changedFields' });
      expect(await auditLogModel.countDocuments().exec()).toBe(0);
    });
  });

  describe('schema', () => {
    it('rejects a key the schema does not declare', async () => {
      const data = { ...buildAuditLogEntry(), at: clock.now(), before: { status: 'active' } };

      const error = await errorOf(repository.create(data));

      expect(error).toMatchObject({ name: 'StrictModeError' });
      expect(await auditLogModel.countDocuments().exec()).toBe(0);
    });

    it('rejects a changed field that is not an identifier, even past the service', async () => {
      const data = { ...buildAuditLogEntry({ changedFields: ['fake value with spaces'] }), at: clock.now() };

      const error = await errorOf(repository.create(data));

      expect(error).toMatchObject({ name: 'ValidationError' });
    });

    it('rejects a free-text reason, even past the service', async () => {
      const data = { ...buildAuditLogEntry({ reason: 'asked by fake@example.test' }), at: clock.now() };

      const error = await errorOf(repository.create(data));

      expect(error).toMatchObject({ name: 'ValidationError', errors: { reason: { kind: 'regexp' } } });
    });

    it('rejects more changed fields than the maximum, even past the service', async () => {
      const changedFields = Array.from({ length: 51 }, (_, index) => `field${String(index)}`);
      const data = { ...buildAuditLogEntry({ changedFields }), at: clock.now() };

      const error = await errorOf(repository.create(data));

      expect(error).toMatchObject({ name: 'ValidationError' });
    });
  });

  describe('repository', () => {
    it('exposes no way to update or delete entries', () => {
      const methods = Object.getOwnPropertyNames(AuditLogRepository.prototype).filter((name) => name !== 'constructor');

      expect(methods).toEqual(['create']);
    });
  });
});
