import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import mongoose, { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { gameConflictWindow } from '../../../../src/modules/games/game-rules';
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
const VENUE = new Types.ObjectId().toHexString();
const START = new Date('2027-03-07T16:00:00.000Z');
const MINUTE = 60_000;

/** `START` moved by `minutes`. */
function at(minutes: number): Date {
  return new Date(START.getTime() + minutes * MINUTE);
}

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

  describe('double booking', () => {
    async function withStatus(data: CreateGameData, status: 'postponed' | 'cancelled'): Promise<void> {
      const created = await repository.create(data);
      await gameModel.updateOne({ _id: created.id }, { $set: { status } }).exec();
    }

    it('builds the partial unique { leagueId, venueId, startsAt } index of scheduled games', async () => {
      const indexes = await gameModel.collection.indexes();

      const venue = indexes.find((index) => index.name === 'leagueId_1_venueId_1_startsAt_1');

      expect(venue?.key).toEqual({ leagueId: 1, venueId: 1, startsAt: 1 });
      expect(venue?.unique).toBe(true);
      expect(venue?.partialFilterExpression).toEqual({ status: 'scheduled' });
    });

    it('rejects a second scheduled game of the league at the same venue and start with a DuplicateKeyError', async () => {
      await repository.create(buildData({ venueId: VENUE }));

      const error = await repository
        .create(buildData({ venueId: VENUE, tournamentId: OTHER_TOURNAMENT }))
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'venueId', 'startsAt'] });
      expect(await gameModel.countDocuments().exec()).toBe(1);
    });

    it.each(['postponed', 'cancelled'] as const)(
      'stores a game at the venue and start of a %s game',
      async (status) => {
        await withStatus(buildData({ venueId: VENUE }), status);

        await repository.create(buildData({ venueId: VENUE }));

        expect(await gameModel.countDocuments().exec()).toBe(2);
      },
    );

    it('stores a game at the same venue id and start in another league', async () => {
      await repository.create(buildData({ venueId: VENUE }));

      await repository.create(buildData({ venueId: VENUE, leagueId: LEAGUE_B }));

      expect(await gameModel.countDocuments().exec()).toBe(2);
    });

    it('lets one of two parallel transactions at the same venue and start commit, the other gets a DuplicateKeyError', async () => {
      const results = await Promise.allSettled([
        connection.transaction((session) => repository.create(buildData({ venueId: VENUE }), session)),
        connection.transaction((session) =>
          repository.create(buildData({ venueId: VENUE, tournamentId: OTHER_TOURNAMENT }), session),
        ),
      ]);

      const rejected = results.filter((result) => result.status === 'rejected');
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toBeInstanceOf(DuplicateKeyError);
      expect(await gameModel.countDocuments().exec()).toBe(1);
    });

    it('finds a game of either entry, on either side, less than 120 minutes away, but not exactly 120', async () => {
      const home = new Types.ObjectId().toHexString();
      const away = new Types.ObjectId().toHexString();
      const before = await repository.create(buildData({ awayEntryId: home, startsAt: at(-119) }));
      await repository.create(buildData({ homeEntryId: away, startsAt: at(120) }));
      await repository.create(buildData({ homeEntryId: home, startsAt: at(-120) }));

      const clash = await repository.findTeamConflict(LEAGUE_A, TOURNAMENT, [home, away], gameConflictWindow(START));
      const later = await repository.findTeamConflict(LEAGUE_A, TOURNAMENT, [away], gameConflictWindow(START));

      expect(clash).toEqual({ id: before.id, tournamentId: TOURNAMENT });
      expect(later).toBeNull();
    });

    it.each([
      [-121, false],
      [-120, false],
      [-119, true],
      [119, true],
      [120, false],
      [121, false],
    ])('finds a team clash with a game %i minutes away: %s', async (minutes, clashes) => {
      const entry = new Types.ObjectId().toHexString();
      const other = await repository.create(buildData({ awayEntryId: entry, startsAt: at(minutes) }));

      const clash = await repository.findTeamConflict(LEAGUE_A, TOURNAMENT, [entry], gameConflictWindow(START));

      expect(clash).toEqual(clashes ? { id: other.id, tournamentId: TOURNAMENT } : null);
    });

    it.each([
      [-121, false],
      [-120, false],
      [-119, true],
      [119, true],
      [120, false],
      [121, false],
    ])('finds a venue clash with a game %i minutes away: %s', async (minutes, clashes) => {
      const other = await repository.create(
        buildData({ venueId: VENUE, tournamentId: OTHER_TOURNAMENT, startsAt: at(minutes) }),
      );

      const clash = await repository.findVenueConflict(LEAGUE_A, VENUE, gameConflictWindow(START));

      expect(clash).toEqual(clashes ? { id: other.id, tournamentId: OTHER_TOURNAMENT } : null);
    });

    it('returns the earliest clash when both entries play other games inside the window', async () => {
      const home = new Types.ObjectId().toHexString();
      const away = new Types.ObjectId().toHexString();
      await repository.create(buildData({ homeEntryId: away, startsAt: at(60) }));
      const earliest = await repository.create(buildData({ awayEntryId: home, startsAt: at(-60) }));

      const clash = await repository.findTeamConflict(LEAGUE_A, TOURNAMENT, [home, away], gameConflictWindow(START));

      expect(clash).toEqual({ id: earliest.id, tournamentId: TOURNAMENT });
    });

    it('returns the earliest venue clash when two games of the league are inside the window', async () => {
      await repository.create(buildData({ venueId: VENUE, startsAt: at(90) }));
      const earliest = await repository.create(
        buildData({ venueId: VENUE, tournamentId: OTHER_TOURNAMENT, startsAt: at(-90) }),
      );

      const clash = await repository.findVenueConflict(LEAGUE_A, VENUE, gameConflictWindow(START));

      expect(clash).toEqual({ id: earliest.id, tournamentId: OTHER_TOURNAMENT });
    });

    it('does not find a clash for a team that plays in the window at another venue of another tournament', async () => {
      const entry = new Types.ObjectId().toHexString();
      await repository.create(buildData({ homeEntryId: entry, venueId: VENUE }));

      const clash = await repository.findVenueConflict(
        LEAGUE_A,
        new Types.ObjectId().toHexString(),
        gameConflictWindow(START),
      );

      expect(clash).toBeNull();
    });

    it('ignores postponed and cancelled games, other tournaments and other leagues for the teams', async () => {
      const home = new Types.ObjectId().toHexString();
      await withStatus(buildData({ homeEntryId: home }), 'postponed');
      await withStatus(buildData({ homeEntryId: home }), 'cancelled');
      await repository.create(buildData({ homeEntryId: home, tournamentId: OTHER_TOURNAMENT }));
      await repository.create(buildData({ homeEntryId: home, leagueId: LEAGUE_B }));

      const clash = await repository.findTeamConflict(LEAGUE_A, TOURNAMENT, [home], gameConflictWindow(START));

      expect(clash).toBeNull();
    });

    it('finds a game at the venue in another tournament of the league, but not exactly 120 minutes away', async () => {
      const other = await repository.create(
        buildData({ venueId: VENUE, tournamentId: OTHER_TOURNAMENT, startsAt: at(119) }),
      );
      await repository.create(buildData({ venueId: VENUE, startsAt: at(-120) }));

      const clash = await repository.findVenueConflict(LEAGUE_A, VENUE, gameConflictWindow(START));
      const earlier = await repository.findVenueConflict(LEAGUE_A, VENUE, gameConflictWindow(at(-240)));

      expect(clash).toEqual({ id: other.id, tournamentId: OTHER_TOURNAMENT });
      expect(earlier).toBeNull();
    });

    it('ignores postponed and cancelled games and other leagues for the venue', async () => {
      await withStatus(buildData({ venueId: VENUE }), 'postponed');
      await withStatus(buildData({ venueId: VENUE, startsAt: at(30) }), 'cancelled');
      await repository.create(buildData({ venueId: VENUE, leagueId: LEAGUE_B }));

      const clash = await repository.findVenueConflict(LEAGUE_A, VENUE, gameConflictWindow(START));

      expect(clash).toBeNull();
    });

    it('uses the list index for the team query and the venue index for the venue query', async () => {
      const window = gameConflictWindow(START);
      const range = mongoose.trusted({ $gt: window.after, $lt: window.before });
      const entry = new Types.ObjectId().toHexString();
      await repository.create(buildData({ venueId: VENUE }));

      const teamPlan: unknown = await gameModel
        .findOne({
          leagueId: LEAGUE_A,
          tournamentId: TOURNAMENT,
          startsAt: range,
          status: 'scheduled',
          $or: [
            { homeEntryId: mongoose.trusted({ $in: [entry] }) },
            { awayEntryId: mongoose.trusted({ $in: [entry] }) },
          ],
        })
        .sort({ startsAt: 1, _id: 1 })
        .explain('queryPlanner');
      const venuePlan: unknown = await gameModel
        .findOne({ leagueId: LEAGUE_A, venueId: VENUE, startsAt: range, status: 'scheduled' })
        .sort({ startsAt: 1, _id: 1 })
        .explain('queryPlanner');

      expect(winningIndexOf(teamPlan)).toBe('leagueId_1_tournamentId_1_startsAt_1__id_1');
      expect(winningIndexOf(venuePlan)).toBe('leagueId_1_venueId_1_startsAt_1');
    });
  });
});

/** Name of the index of the winning plan of an `explain('queryPlanner')`, searched in its stages. */
function winningIndexOf(plan: unknown): string | undefined {
  const winning = findKey(plan, 'winningPlan');
  return typeof winning === 'object' ? findIndexName(winning) : undefined;
}

function findKey(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  if (key in value) return (value as Record<string, unknown>)[key];
  for (const child of Object.values(value)) {
    const found = findKey(child, key);
    if (found !== undefined) return found;
  }
  return undefined;
}

function findIndexName(value: unknown): string | undefined {
  const name = findKey(value, 'indexName');
  return typeof name === 'string' ? name : undefined;
}
