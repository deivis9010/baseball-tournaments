import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { Umpire } from '../../../../src/modules/umpires/schemas/umpire.schema';
import { UmpiresModule } from '../../../../src/modules/umpires/umpires.module';
import { UmpiresRepository } from '../../../../src/modules/umpires/umpires.repository';
import { UmpiresService } from '../../../../src/modules/umpires/umpires.service';
import { buildUmpireInput } from '../../../builders/umpire.builder';

/** Fake roles: the lock must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('UmpiresService.lockActiveUmpire (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let umpireModel: Model<Umpire>;
  let repository: UmpiresRepository;
  let service: UmpiresService;
  let transactions: TransactionRunner;

  async function revisionOf(id: string): Promise<unknown> {
    const stored = await umpireModel.collection.findOne({ _id: new Types.ObjectId(id) });
    return stored?.revision;
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, OrganizationsModule.forRoot(FAKE_ROLES), UmpiresModule],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    umpireModel = moduleRef.get<Model<Umpire>>(getModelToken(Umpire.name));
    repository = moduleRef.get(UmpiresRepository);
    service = moduleRef.get(UmpiresService);
    transactions = moduleRef.get(TransactionRunner);
    await umpireModel.syncIndexes();
  });

  beforeEach(async () => {
    await umpireModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  it('increases the revision inside a committed transaction and returns the active umpire', async () => {
    const created = await repository.create({ ...buildUmpireInput(), leagueId: LEAGUE_A });

    const locked = await transactions.run((session) => service.lockActiveUmpire(LEAGUE_A, created.id, session));

    expect(locked).toMatchObject({ id: created.id, leagueId: LEAGUE_A, name: created.name, active: true });
    expect(locked).not.toHaveProperty('revision');
    expect(await revisionOf(created.id)).toBe(1);
  });

  it('keeps updatedAt when the lock increases the revision', async () => {
    const created = await repository.create({ ...buildUmpireInput(), leagueId: LEAGUE_A });
    // An old date, so a refreshed `updatedAt` could never match it by chance.
    const past = new Date('2026-01-15T10:00:00.000Z');
    await umpireModel.collection.updateOne({ _id: new Types.ObjectId(created.id) }, { $set: { updatedAt: past } });

    const locked = await transactions.run((session) => service.lockActiveUmpire(LEAGUE_A, created.id, session));

    const stored = await umpireModel.collection.findOne({ _id: new Types.ObjectId(created.id) });
    expect(stored?.revision).toBe(1);
    expect(stored?.updatedAt).toEqual(past);
    expect(locked.updatedAt).toEqual(past);
  });

  it('answers 409 UMPIRE_INACTIVE for an inactive umpire and the aborted transaction keeps the revision', async () => {
    const created = await repository.create({ ...buildUmpireInput(), leagueId: LEAGUE_A });
    await repository.update(LEAGUE_A, created.id, { active: false });

    const error = await errorOf(transactions.run((session) => service.lockActiveUmpire(LEAGUE_A, created.id, session)));

    expect(error).toMatchObject({ code: 'UMPIRE_INACTIVE', status: 409 });
    expect(await revisionOf(created.id)).toBe(0);
  });

  it("answers 404 UMPIRE_NOT_FOUND for another league's umpire and does not touch it", async () => {
    const ofB = await repository.create({ ...buildUmpireInput(), leagueId: LEAGUE_B });

    const error = await errorOf(transactions.run((session) => service.lockActiveUmpire(LEAGUE_A, ofB.id, session)));

    expect(error).toMatchObject({ code: 'UMPIRE_NOT_FOUND', status: 404 });
    expect(await revisionOf(ofB.id)).toBe(0);
  });

  it('makes a concurrent deactivation conflict while the lock is held', async () => {
    const created = await repository.create({ ...buildUmpireInput(), leagueId: LEAGUE_A });
    const lockSession = await connection.startSession();
    const otherSession = await connection.startSession();
    lockSession.startTransaction();
    otherSession.startTransaction();

    try {
      await service.lockActiveUmpire(LEAGUE_A, created.id, lockSession);
      const conflict = await errorOf(repository.update(LEAGUE_A, created.id, { active: false }, otherSession));

      expect(conflict).toMatchObject({ codeName: 'WriteConflict' });
    } finally {
      await otherSession.abortTransaction().catch(() => undefined);
      await lockSession.abortTransaction();
      await Promise.all([otherSession.endSession(), lockSession.endSession()]);
    }
    expect((await repository.findById(LEAGUE_A, created.id))?.active).toBe(true);
  });
});
