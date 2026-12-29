import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { Venue } from '../../../../src/modules/venues/schemas/venue.schema';
import { VenuesModule } from '../../../../src/modules/venues/venues.module';
import { VenuesRepository } from '../../../../src/modules/venues/venues.repository';
import { VenuesService } from '../../../../src/modules/venues/venues.service';
import { buildVenueInput } from '../../../builders/venue.builder';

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

describe('VenuesService.lockActiveVenue (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let venueModel: Model<Venue>;
  let repository: VenuesRepository;
  let service: VenuesService;
  let transactions: TransactionRunner;

  async function revisionOf(id: string): Promise<unknown> {
    const stored = await venueModel.collection.findOne({ _id: new Types.ObjectId(id) });
    return stored?.revision;
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, OrganizationsModule.forRoot(FAKE_ROLES), VenuesModule],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    venueModel = moduleRef.get<Model<Venue>>(getModelToken(Venue.name));
    repository = moduleRef.get(VenuesRepository);
    service = moduleRef.get(VenuesService);
    transactions = moduleRef.get(TransactionRunner);
    await venueModel.syncIndexes();
  });

  beforeEach(async () => {
    await venueModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  it('increases the revision inside a committed transaction and returns the active venue', async () => {
    const created = await repository.create({ ...buildVenueInput(), leagueId: LEAGUE_A });

    const locked = await transactions.run((session) => service.lockActiveVenue(LEAGUE_A, created.id, session));

    expect(locked).toMatchObject({ id: created.id, leagueId: LEAGUE_A, name: created.name, active: true });
    expect(locked).not.toHaveProperty('revision');
    expect(await revisionOf(created.id)).toBe(1);
  });

  it('keeps updatedAt when the lock increases the revision', async () => {
    const created = await repository.create({ ...buildVenueInput(), leagueId: LEAGUE_A });
    // An old date, so a refreshed `updatedAt` could never match it by chance.
    const past = new Date('2026-01-15T10:00:00.000Z');
    await venueModel.collection.updateOne({ _id: new Types.ObjectId(created.id) }, { $set: { updatedAt: past } });

    const locked = await transactions.run((session) => service.lockActiveVenue(LEAGUE_A, created.id, session));

    const stored = await venueModel.collection.findOne({ _id: new Types.ObjectId(created.id) });
    expect(stored?.revision).toBe(1);
    expect(stored?.updatedAt).toEqual(past);
    expect(locked.updatedAt).toEqual(past);
  });

  it('answers 409 VENUE_INACTIVE for an inactive venue and the aborted transaction keeps the revision', async () => {
    const created = await repository.create({ ...buildVenueInput(), leagueId: LEAGUE_A });
    await repository.update(LEAGUE_A, created.id, { active: false });

    const error = await errorOf(transactions.run((session) => service.lockActiveVenue(LEAGUE_A, created.id, session)));

    expect(error).toMatchObject({ code: 'VENUE_INACTIVE', status: 409 });
    expect(await revisionOf(created.id)).toBe(0);
  });

  it("answers 404 VENUE_NOT_FOUND for another league's venue and does not touch it", async () => {
    const ofB = await repository.create({ ...buildVenueInput(), leagueId: LEAGUE_B });

    const error = await errorOf(transactions.run((session) => service.lockActiveVenue(LEAGUE_A, ofB.id, session)));

    expect(error).toMatchObject({ code: 'VENUE_NOT_FOUND', status: 404 });
    expect(await revisionOf(ofB.id)).toBe(0);
  });

  it('makes a concurrent deactivation conflict while the lock is held', async () => {
    const created = await repository.create({ ...buildVenueInput(), leagueId: LEAGUE_A });
    const lockSession = await connection.startSession();
    const otherSession = await connection.startSession();
    lockSession.startTransaction();
    otherSession.startTransaction();

    try {
      await service.lockActiveVenue(LEAGUE_A, created.id, lockSession);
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
