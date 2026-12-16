import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { ClockModule } from '../../../../src/common/time/clock.module';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../../../src/core/audit-log/schemas/audit-log.schema';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { OrganizationsService } from '../../../../src/core/organizations/organizations.service';
import { Organization } from '../../../../src/core/organizations/schemas/organization.schema';
import { Season } from '../../../../src/modules/seasons/schemas/season.schema';
import { SeasonsModule } from '../../../../src/modules/seasons/seasons.module';
import { SeasonsRepository } from '../../../../src/modules/seasons/seasons.repository';
import { SeasonsService } from '../../../../src/modules/seasons/seasons.service';
import type { CreateSeasonData, CreateSeasonInput } from '../../../../src/modules/seasons/seasons.types';
import { buildOrganizationInput } from '../../../builders/organization.builder';
import { buildSeasonInput, buildUnnamedSeasonInput } from '../../../builders/season.builder';

/** Fake roles: the module must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const LEAGUE_B = new Types.ObjectId().toHexString();

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

/** A promise with its resolve function outside, to coordinate two concurrent transactions. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('Seasons (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let seasonModel: Model<Season>;
  let repository: SeasonsRepository;
  let service: SeasonsService;
  let transactions: TransactionRunner;
  let leagueA: string;

  function buildData(overrides: Partial<CreateSeasonInput> = {}, leagueId = leagueA): CreateSeasonData {
    return { ...buildSeasonInput(overrides), leagueId };
  }

  async function revisionOf(id: string): Promise<unknown> {
    const stored = await seasonModel.collection.findOne({ _id: new Types.ObjectId(id) });
    return stored?.revision;
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, OrganizationsModule.forRoot(FAKE_ROLES), SeasonsModule],
      providers: [TransactionRunner],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    seasonModel = moduleRef.get<Model<Season>>(getModelToken(Season.name));
    repository = moduleRef.get(SeasonsRepository);
    service = moduleRef.get(SeasonsService);
    transactions = moduleRef.get(TransactionRunner);
    // Transactions need the collections to exist; the 409 tests need the unique index.
    await Promise.all(
      [Season.name, Organization.name, AuditLog.name].map((name) =>
        moduleRef.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );
    leagueA = (await moduleRef.get(OrganizationsService).createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT))
      .id;
  });

  beforeEach(async () => {
    await seasonModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('indexes', () => {
    it('has a unique index on year inside the league', async () => {
      const indexes = await seasonModel.listIndexes();

      expect(indexes).toEqual(
        expect.arrayContaining([expect.objectContaining({ key: { leagueId: 1, year: 1 }, unique: true })]),
      );
    });

    it('rejects the same year twice in one league with a DuplicateKeyError on the year index', async () => {
      await repository.create(buildData({ year: 2026 }));

      const error = await errorOf(repository.create(buildData({ year: 2026 })));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'year'] });
    });

    it('allows the same year in another league and the same name twice in one league', async () => {
      await repository.create(buildData({ year: 2026, name: 'Fake Shared' }));

      const inB = await repository.create(buildData({ year: 2026 }, LEAGUE_B));
      const sameName = await repository.create(buildData({ name: 'Fake Shared' }));

      expect(inB).toMatchObject({ leagueId: LEAGUE_B, year: 2026 });
      expect(sameName.name).toBe('Fake Shared');
    });
  });

  describe('records', () => {
    it('creates a planned season with revision 0 that never leaves the repository', async () => {
      const created = await repository.create(buildData());

      const stored = await seasonModel.collection.findOne({ _id: new Types.ObjectId(created.id) });
      expect(created.status).toBe('planned');
      expect(stored).toMatchObject({ revision: 0, status: 'planned' });
      expect(Object.keys(created).sort()).toEqual([
        'createdAt',
        'id',
        'leagueId',
        'name',
        'status',
        'updatedAt',
        'year',
      ]);
    });

    it('stores no name when the season has none and removes it with null', async () => {
      const unnamed = await repository.create({ ...buildUnnamedSeasonInput(), leagueId: leagueA });
      const named = await repository.create(buildData());

      const removed = await repository.update(leagueA, named.id, { name: null });

      expect(unnamed).not.toHaveProperty('name');
      expect(removed).not.toHaveProperty('name');
      expect(await seasonModel.collection.countDocuments({ name: { $exists: true } })).toBe(0);
    });

    it.each([2026.5, 1999, 2101])('rejects the year %p with a Mongoose ValidationError', async (year) => {
      const error = await errorOf(repository.create(buildData({ year })));

      expect(error).toMatchObject({ name: 'ValidationError', errors: { year: expect.anything() as unknown } });
    });

    it('increases revision on every write: update, setStatus and bumpRevision', async () => {
      const created = await repository.create(buildData());

      await repository.update(leagueA, created.id, { name: 'Fake renamed' });
      const afterUpdate = await revisionOf(created.id);
      await repository.setStatus(leagueA, created.id, 'active');
      const afterStatus = await revisionOf(created.id);
      const locked = await repository.bumpRevision(leagueA, created.id);

      expect([afterUpdate, afterStatus, await revisionOf(created.id)]).toEqual([1, 2, 3]);
      expect(locked).toMatchObject({ id: created.id, name: 'Fake renamed', status: 'active' });
    });
  });

  describe('league filter', () => {
    it('does not find, update, lock or delete a season of another league', async () => {
      const ofB = await repository.create(buildData({}, LEAGUE_B));

      expect(await repository.findById(leagueA, ofB.id)).toBeNull();
      expect(await repository.update(leagueA, ofB.id, { name: 'Fake hijacked' })).toBeNull();
      expect(await repository.setStatus(leagueA, ofB.id, 'active')).toBeNull();
      expect(await repository.bumpRevision(leagueA, ofB.id)).toBeNull();
      expect(await repository.delete(leagueA, ofB.id)).toBe(false);
      expect(await repository.findById(LEAGUE_B, ofB.id)).toEqual(ofB);
      expect(await revisionOf(ofB.id)).toBe(0);
    });

    it('pages only the seasons of the league, newest year first, filtered by status', async () => {
      const older = await repository.create(buildData({ year: 2024 }));
      const newest = await repository.create(buildData({ year: 2026 }));
      const middle = await repository.create(buildData({ year: 2025 }));
      const active = await repository.setStatus(leagueA, middle.id, 'active');
      await repository.create(buildData({ year: 2027 }, LEAGUE_B));

      const all = await repository.findPage(leagueA, {}, { page: 1, limit: 10 });
      const onlyActive = await repository.findPage(leagueA, { status: 'active' }, { page: 1, limit: 10 });
      const second = await repository.findPage(leagueA, {}, { page: 2, limit: 1 });

      expect(all).toEqual({ items: [newest, active, older], total: 3 });
      expect(onlyActive).toEqual({ items: [active], total: 1 });
      expect(second).toEqual({ items: [active], total: 3 });
    });
  });

  describe('service writes', () => {
    it('increases revision once per update and status change, and not for a PATCH that changes nothing', async () => {
      const created = await service.create(leagueA, buildSeasonInput(), SYSTEM_CONTEXT);

      await service.update(leagueA, created.id, { name: 'Fake renamed' }, SYSTEM_CONTEXT);
      await service.update(leagueA, created.id, { name: 'Fake renamed' }, SYSTEM_CONTEXT);
      await service.changeStatus(leagueA, created.id, 'active', SYSTEM_CONTEXT);

      expect(await revisionOf(created.id)).toBe(2);
    });

    it('deletes an unused season', async () => {
      const created = await service.create(leagueA, buildSeasonInput(), SYSTEM_CONTEXT);

      await service.delete(leagueA, created.id, SYSTEM_CONTEXT);

      expect(await repository.findById(leagueA, created.id)).toBeNull();
    });
  });

  describe('lockOpenSeason', () => {
    it('increases revision inside the transaction and returns the season with its year', async () => {
      const created = await repository.create(buildData({ year: 2026 }));

      const locked = await transactions.run((session) => service.lockOpenSeason(leagueA, created.id, session));

      expect(locked).toMatchObject({ id: created.id, year: 2026, status: 'planned' });
      expect(await revisionOf(created.id)).toBe(1);
    });

    it("keeps the revision when the caller's transaction aborts after the lock", async () => {
      const created = await repository.create(buildData());

      const error = await errorOf(
        transactions.run(async (session) => {
          await service.lockOpenSeason(leagueA, created.id, session);
          throw new Error('fake caller failure');
        }),
      );

      expect(error).toMatchObject({ message: 'fake caller failure' });
      expect(await revisionOf(created.id)).toBe(0);
    });

    it('answers 409 SEASON_FINISHED and keeps the revision for a finished season', async () => {
      const created = await repository.create(buildData());
      await repository.setStatus(leagueA, created.id, 'finished');

      const error = await errorOf(transactions.run((session) => service.lockOpenSeason(leagueA, created.id, session)));

      expect(error).toMatchObject({ code: 'SEASON_FINISHED', status: 409 });
      expect(await revisionOf(created.id)).toBe(1);
    });

    it('answers 404 SEASON_NOT_FOUND for a season of another league', async () => {
      const ofB = await repository.create(buildData({}, LEAGUE_B));

      const error = await errorOf(transactions.run((session) => service.lockOpenSeason(leagueA, ofB.id, session)));

      expect(error).toMatchObject({ code: 'SEASON_NOT_FOUND', status: 404 });
      expect(await revisionOf(ofB.id)).toBe(0);
    });
  });

  describe('concurrent transactions on one season', () => {
    /**
     * The first transaction increases `revision` and stays open; the second one writes the same
     * document, gets a WriteConflict (label TransientTransactionError) and `TransactionRunner` retries
     * it. Once the first commits, the retry succeeds: both commit and nothing is lost.
     */
    it('retries the transaction that hits a write conflict, so both commit', async () => {
      const created = await repository.create(buildData());
      const firstWrote = deferred();
      const releaseFirst = deferred();
      let secondAttempts = 0;

      const first = transactions.run(async (session) => {
        await repository.bumpRevision(leagueA, created.id, session);
        firstWrote.resolve();
        await releaseFirst.promise;
      });
      await firstWrote.promise;
      const second = transactions.run(async (session) => {
        secondAttempts += 1;
        // The second attempt means the first one failed with a retried conflict: let the first commit.
        if (secondAttempts === 2) releaseFirst.resolve();
        await service.lockOpenSeason(leagueA, created.id, session);
      });
      // If the second ever committed on its first attempt, release the first anyway (the test then fails).
      const secondDone = second.finally(() => {
        releaseFirst.resolve();
      });

      await Promise.all([first, secondDone]);

      expect(secondAttempts).toBeGreaterThanOrEqual(2);
      expect(await revisionOf(created.id)).toBe(2);
    });

    it('does not retry a business error: it aborts once and reaches the caller', async () => {
      const created = await repository.create(buildData());
      await repository.setStatus(leagueA, created.id, 'finished');
      let attempts = 0;

      const error = await errorOf(
        transactions.run(async (session) => {
          attempts += 1;
          await service.lockOpenSeason(leagueA, created.id, session);
        }),
      );

      expect(error).toMatchObject({ code: 'SEASON_FINISHED' });
      expect(attempts).toBe(1);
    });
  });
});
