import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { RostersRepository } from '../../../../src/modules/rosters/rosters.repository';
import type { CreateRosterEntryData } from '../../../../src/modules/rosters/rosters.types';
import { RosterEntry, RosterEntrySchema } from '../../../../src/modules/rosters/schemas/roster-entry.schema';

const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();
const TOURNAMENT = new Types.ObjectId().toHexString();
const OTHER_TOURNAMENT = new Types.ObjectId().toHexString();
const TEAM_ENTRY = new Types.ObjectId().toHexString();
const TEAM = new Types.ObjectId().toHexString();
const AT = new Date('2026-03-01T12:00:00.000Z');

function buildData(overrides: Partial<CreateRosterEntryData> = {}): CreateRosterEntryData {
  return {
    leagueId: LEAGUE_A,
    seasonId: new Types.ObjectId().toHexString(),
    tournamentId: TOURNAMENT,
    teamEntryId: TEAM_ENTRY,
    teamId: TEAM,
    playerId: new Types.ObjectId().toHexString(),
    number: 7,
    positions: ['pitcher'],
    linkedByCurp: false,
    proposedAt: AT,
    proposedBy: new Types.ObjectId().toHexString(),
    ...overrides,
  };
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('RostersRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let model: Model<RosterEntry>;
  let repository: RostersRepository;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        AppConfigModule,
        DatabaseModule,
        MongooseModule.forFeature([{ name: RosterEntry.name, schema: RosterEntrySchema }]),
      ],
      providers: [RostersRepository],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    model = moduleRef.get<Model<RosterEntry>>(getModelToken(RosterEntry.name));
    repository = moduleRef.get(RostersRepository);
    await model.syncIndexes();
  });

  beforeEach(async () => {
    await model.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  async function setStatus(id: string, status: string, active: boolean): Promise<void> {
    await model.updateOne({ _id: id }, { $set: { status, active } }).exec();
  }

  describe('indexes', () => {
    it('builds the unique partial indexes and the read indexes, each led by leagueId', async () => {
      const indexes = await model.collection.indexes();

      expect(indexes.find((index) => index.name === 'leagueId_1_tournamentId_1_playerId_1')).toMatchObject({
        unique: true,
        partialFilterExpression: { active: true },
      });
      expect(indexes.find((index) => index.name === 'leagueId_1_teamEntryId_1_number_1')).toMatchObject({
        unique: true,
        partialFilterExpression: { status: 'approved' },
      });
      expect(indexes.map(({ name }) => name)).toEqual(
        expect.arrayContaining(['leagueId_1_teamEntryId_1_number_1__id_1', 'leagueId_1_playerId_1_tournamentId_1']),
      );
    });

    it('rejects a second active entry of a player in a tournament, with the index fields', async () => {
      const data = buildData();
      await repository.createProposed(data);

      const error = await errorOf(
        repository.createProposed({ ...data, teamEntryId: new Types.ObjectId().toHexString() }),
      );

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'tournamentId', 'playerId'] });
    });

    it('accepts a new active entry once the old one is inactive, and the player in another tournament', async () => {
      const data = buildData();
      const first = await repository.createProposed(data);
      await repository.createProposed({ ...data, tournamentId: OTHER_TOURNAMENT });
      await setStatus(first.id, 'released', false);

      const again = await repository.createProposed(data);

      expect(again.active).toBe(true);
    });

    it('lets two proposals share a number but not two approved entries', async () => {
      const first = await repository.createProposed(buildData());
      const second = await repository.createProposed(buildData());
      await setStatus(first.id, 'approved', true);

      const error = await errorOf(model.updateOne({ _id: second.id }, { $set: { status: 'approved' } }).exec());

      expect(error).toMatchObject({ code: 11000 });
    });
  });

  describe('create', () => {
    it('stores a proposed, active entry and returns only the public fields', async () => {
      const created = await repository.createProposed(buildData());

      expect(created).toMatchObject({ status: 'proposed', active: true, positions: ['pitcher'] });
      expect(Object.keys(created)).not.toContain('revision');
    });

    it.each([
      ['a number above 99', { number: 100 }],
      ['a number with decimals', { number: 1.5 }],
    ])('rejects %s', async (_case, overrides) => {
      expect(await errorOf(repository.createProposed(buildData(overrides)))).toMatchObject({ name: 'ValidationError' });
    });

    it('rejects a repeated position', async () => {
      const error = await errorOf(repository.createProposed(buildData({ positions: ['pitcher', 'pitcher'] })));

      expect(error).toMatchObject({ name: 'ValidationError' });
    });
  });

  describe('reads', () => {
    it('lists the roster of one team entry of one league by number', async () => {
      const ten = await repository.createProposed(buildData({ number: 10 }));
      const two = await repository.createProposed(buildData({ number: 2 }));
      await repository.createProposed(buildData({ teamEntryId: new Types.ObjectId().toHexString() }));
      await repository.createProposed(buildData({ leagueId: LEAGUE_B }));

      const page = await repository.findPage(LEAGUE_A, TEAM_ENTRY, { page: 1, limit: 20 });

      expect(page.total).toBe(2);
      expect(page.items.map(({ id }) => id)).toEqual([two.id, ten.id]);
    });

    it('finds every entry of a player in the league only', async () => {
      const data = buildData();
      await repository.createProposed(data);
      await repository.createProposed({ ...data, leagueId: LEAGUE_B });

      expect(await repository.findByPlayer(LEAGUE_A, data.playerId)).toHaveLength(1);
    });

    it('tells whether an active entry of the team has a number', async () => {
      const created = await repository.createProposed(buildData({ number: 12 }));

      expect(await repository.hasActiveNumber(LEAGUE_A, TEAM_ENTRY, 12)).toBe(true);
      expect(await repository.hasActiveNumber(LEAGUE_A, TEAM_ENTRY, 13)).toBe(false);
      expect(await repository.hasActiveNumber(LEAGUE_B, TEAM_ENTRY, 12)).toBe(false);
      await setStatus(created.id, 'rejected', false);
      expect(await repository.hasActiveNumber(LEAGUE_A, TEAM_ENTRY, 12)).toBe(false);
    });

    it('tells whether a player is active on one of some teams', async () => {
      const data = buildData();
      await repository.createProposed(data);

      expect(await repository.isActiveOnTeams(LEAGUE_A, data.playerId, [TEAM])).toBe(true);
      expect(await repository.isActiveOnTeams(LEAGUE_A, data.playerId, [new Types.ObjectId().toHexString()])).toBe(
        false,
      );
      expect(await repository.isActiveOnTeams(LEAGUE_A, data.playerId, [])).toBe(false);
      expect(await repository.isActiveOnTeams(LEAGUE_B, data.playerId, [TEAM])).toBe(false);
    });

    it('does not count an entry linked by CURP until it is approved', async () => {
      const data = buildData({ linkedByCurp: true });
      const created = await repository.createProposed(data);

      const proposed = await repository.isActiveOnTeams(LEAGUE_A, data.playerId, [TEAM]);
      await setStatus(created.id, 'approved', true);
      const approved = await repository.isActiveOnTeams(LEAGUE_A, data.playerId, [TEAM]);

      expect([proposed, approved]).toEqual([false, true]);
    });
  });
});
