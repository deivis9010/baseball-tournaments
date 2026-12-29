import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { GamesModule } from '../../../../src/modules/games/games.module';
import { GamesRepository } from '../../../../src/modules/games/games.repository';
import type { CreateGameData } from '../../../../src/modules/games/games.types';
import { Game } from '../../../../src/modules/games/schemas/game.schema';

/** Fake roles: the repository must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();
const TOURNAMENT = new Types.ObjectId().toHexString();
const OTHER_TOURNAMENT = new Types.ObjectId().toHexString();

function buildData(overrides: Partial<CreateGameData> = {}): CreateGameData {
  return {
    leagueId: LEAGUE_A,
    tournamentId: TOURNAMENT,
    homeEntryId: new Types.ObjectId().toHexString(),
    awayEntryId: new Types.ObjectId().toHexString(),
    venueId: new Types.ObjectId().toHexString(),
    startsAt: new Date('2027-03-07T16:00:00.000Z'),
    ...overrides,
  };
}

describe('GamesRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let gameModel: Model<Game>;
  let repository: GamesRepository;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, OrganizationsModule.forRoot(FAKE_ROLES), GamesModule],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    gameModel = moduleRef.get<Model<Game>>(getModelToken(Game.name));
    repository = moduleRef.get(GamesRepository);
    await gameModel.syncIndexes();
  });

  beforeEach(async () => {
    await gameModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  it('builds the { leagueId, tournamentId, startsAt, _id } index of the list', async () => {
    const indexes = await gameModel.collection.indexes();

    const list = indexes.find((index) => index.name === 'leagueId_1_tournamentId_1_startsAt_1__id_1');

    expect(list?.key).toEqual({ leagueId: 1, tournamentId: 1, startsAt: 1, _id: 1 });
    expect(list?.unique).toBeUndefined();
  });

  it('stores a scheduled game at revision 1 without umpires or changes', async () => {
    const data = buildData();

    const created = await repository.create(data);

    expect(created).toEqual({
      id: expect.any(String),
      ...data,
      umpires: [],
      status: 'scheduled',
      revision: 1,
      changeHistory: [],
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
  });

  it('lists the games by start time, then by id, one page at a time', async () => {
    const late = await repository.create(buildData({ startsAt: new Date('2027-03-14T16:00:00.000Z') }));
    const firstAtTen = await repository.create(buildData());
    const secondAtTen = await repository.create(buildData());
    const early = await repository.create(buildData({ startsAt: new Date('2027-03-07T14:00:00.000Z') }));

    const first = await repository.findPage(LEAGUE_A, TOURNAMENT, {}, { page: 1, limit: 3 });
    const second = await repository.findPage(LEAGUE_A, TOURNAMENT, {}, { page: 2, limit: 3 });

    expect(first.items.map(({ id }) => id)).toEqual([early.id, firstAtTen.id, secondAtTen.id]);
    expect(second.items.map(({ id }) => id)).toEqual([late.id]);
    expect(first.total).toBe(4);
  });

  it('filters the list by status', async () => {
    const scheduled = await repository.create(buildData());
    const postponed = await repository.create(buildData());
    await gameModel.updateOne({ _id: postponed.id }, { $set: { status: 'postponed' } }).exec();

    const page = await repository.findPage(LEAGUE_A, TOURNAMENT, { status: 'scheduled' }, { page: 1, limit: 20 });

    expect(page.items.map(({ id }) => id)).toEqual([scheduled.id]);
    expect(page.total).toBe(1);
  });

  it('uses the list index for the query of a tournament', async () => {
    await repository.create(buildData());

    const plan: unknown = await gameModel
      .find({ leagueId: LEAGUE_A, tournamentId: TOURNAMENT })
      .sort({ startsAt: 1, _id: 1 })
      .explain('queryPlanner');

    expect(JSON.stringify(plan)).toContain('leagueId_1_tournamentId_1_startsAt_1__id_1');
  });

  it('never finds a game of another league or tournament', async () => {
    const ofB = await repository.create(buildData({ leagueId: LEAGUE_B }));
    const ofOther = await repository.create(buildData({ tournamentId: OTHER_TOURNAMENT }));

    const byLeague = await repository.findById(LEAGUE_A, TOURNAMENT, ofB.id);
    const byTournament = await repository.findById(LEAGUE_A, TOURNAMENT, ofOther.id);
    const page = await repository.findPage(LEAGUE_A, TOURNAMENT, {}, { page: 1, limit: 20 });

    expect(byLeague).toBeNull();
    expect(byTournament).toBeNull();
    expect(page.items).toEqual([]);
  });
});
