import type { GameStatus } from '@baseball-tournaments/contracts/baseball';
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
import type { CreateGameData, GameChangeRecord, GameRecord } from '../../../../src/modules/games/games.types';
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
    umpireIds: [],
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

  describe('umpire conflicts', () => {
    const UMPIRE = new Types.ObjectId().toHexString();
    const OTHER_UMPIRE = new Types.ObjectId().toHexString();

    async function withStatus(data: CreateGameData, status: 'postponed' | 'cancelled'): Promise<void> {
      const created = await repository.create(data);
      await gameModel.updateOne({ _id: created.id }, { $set: { status } }).exec();
    }

    it('stores the umpires of a new game in the given order', async () => {
      const created = await repository.create(buildData({ umpireIds: [OTHER_UMPIRE, UMPIRE] }));

      const found = await repository.findById(LEAGUE_A, TOURNAMENT, created.id);

      expect(found?.umpireIds).toEqual([OTHER_UMPIRE, UMPIRE]);
    });

    it('builds the partial multikey { leagueId, umpires, startsAt } index of scheduled games', async () => {
      const indexes = await gameModel.collection.indexes();

      const umpires = indexes.find((index) => index.name === 'leagueId_1_umpires_1_startsAt_1');

      expect(umpires?.key).toEqual({ leagueId: 1, umpires: 1, startsAt: 1 });
      expect(umpires?.unique).toBeUndefined();
      expect(umpires?.partialFilterExpression).toEqual({ status: 'scheduled' });
    });

    it.each([
      [-121, false],
      [-120, false],
      [-119, true],
      [119, true],
      [120, false],
      [121, false],
    ])('finds an umpire clash with a game %i minutes away: %s', async (minutes, clashes) => {
      const other = await repository.create(
        buildData({ umpireIds: [UMPIRE], tournamentId: OTHER_TOURNAMENT, startsAt: at(minutes) }),
      );

      const clash = await repository.findUmpireConflict(LEAGUE_A, [UMPIRE], gameConflictWindow(START));

      expect(clash).toEqual(clashes ? { id: other.id, tournamentId: OTHER_TOURNAMENT, umpireId: UMPIRE } : null);
    });

    it('names the first of the asked umpires that the clashing game has', async () => {
      const other = await repository.create(buildData({ umpireIds: [UMPIRE, OTHER_UMPIRE], startsAt: at(30) }));

      const clash = await repository.findUmpireConflict(
        LEAGUE_A,
        [new Types.ObjectId().toHexString(), OTHER_UMPIRE, UMPIRE],
        gameConflictWindow(START),
      );

      expect(clash).toEqual({ id: other.id, tournamentId: TOURNAMENT, umpireId: OTHER_UMPIRE });
    });

    it('ignores postponed and cancelled games, other leagues and the game itself', async () => {
      await withStatus(buildData({ umpireIds: [UMPIRE] }), 'postponed');
      await withStatus(buildData({ umpireIds: [UMPIRE], startsAt: at(30) }), 'cancelled');
      await repository.create(buildData({ umpireIds: [UMPIRE], leagueId: LEAGUE_B }));
      const self = await repository.create(buildData({ umpireIds: [UMPIRE], startsAt: at(60) }));

      const clash = await repository.findUmpireConflict(
        LEAGUE_A,
        [UMPIRE],
        gameConflictWindow(START),
        undefined,
        self.id,
      );

      expect(clash).toBeNull();
    });

    it('answers null without a query for no umpires', async () => {
      await repository.create(buildData({ umpireIds: [UMPIRE] }));

      const clash = await repository.findUmpireConflict(LEAGUE_A, [], gameConflictWindow(START));

      expect(clash).toBeNull();
    });

    it('uses the umpire index for the umpire query', async () => {
      const window = gameConflictWindow(START);
      await repository.create(buildData({ umpireIds: [UMPIRE] }));

      const plan: unknown = await gameModel
        .findOne({
          leagueId: LEAGUE_A,
          umpires: mongoose.trusted({ $in: [new Types.ObjectId(UMPIRE)] }),
          startsAt: mongoose.trusted({ $gt: window.after, $lt: window.before }),
          status: 'scheduled',
        })
        .sort({ startsAt: 1, _id: 1 })
        .explain('queryPlanner');

      expect(winningIndexOf(plan)).toBe('leagueId_1_umpires_1_startsAt_1');
    });
  });

  describe("a scorer's games", () => {
    const SCORER = new Types.ObjectId().toHexString();
    const OTHER_SCORER = new Types.ObjectId().toHexString();
    const ALL = { statuses: ['scheduled', 'returned', 'submitted', 'published'] } as const;
    const OPEN = [TOURNAMENT, OTHER_TOURNAMENT] as const;

    async function storedWith(data: CreateGameData, status: GameStatus): Promise<GameRecord> {
      const created = await repository.create(data);
      await gameModel.updateOne({ _id: created.id }, { $set: { status } }).exec();
      return created;
    }

    it('builds the partial { leagueId, scorerId, startsAt, _id } index of games with a scorer', async () => {
      const indexes = await gameModel.collection.indexes();

      const scorer = indexes.find((index) => index.name === 'leagueId_1_scorerId_1_startsAt_1__id_1');

      expect(scorer?.key).toEqual({ leagueId: 1, scorerId: 1, startsAt: 1, _id: 1 });
      expect(scorer?.unique).toBeUndefined();
      expect(scorer?.partialFilterExpression).toEqual({ scorerId: { $exists: true } });
    });

    it('lists the games of the scorer in every tournament of the league, by start then id, one page at a time', async () => {
      const late = await repository.create(buildData({ scorerId: SCORER, startsAt: at(60 * 24) }));
      const firstAtStart = await repository.create(buildData({ scorerId: SCORER, tournamentId: OTHER_TOURNAMENT }));
      const secondAtStart = await repository.create(buildData({ scorerId: SCORER }));
      const early = await repository.create(buildData({ scorerId: SCORER, startsAt: at(-120) }));

      const first = await repository.findPageOfScorer(LEAGUE_A, SCORER, OPEN, ALL, { page: 1, limit: 3 });
      const second = await repository.findPageOfScorer(LEAGUE_A, SCORER, OPEN, ALL, { page: 2, limit: 3 });

      expect(first.items.map(({ id }) => id)).toEqual([early.id, firstAtStart.id, secondAtStart.id]);
      expect(second.items.map(({ id }) => id)).toEqual([late.id]);
      expect(first.total).toBe(4);
      expect(second.total).toBe(4);
    });

    it('leaves out games of another scorer, without a scorer or of another league', async () => {
      const mine = await repository.create(buildData({ scorerId: SCORER }));
      await repository.create(buildData({ scorerId: OTHER_SCORER, startsAt: at(180) }));
      await repository.create(buildData({ startsAt: at(360) }));
      await repository.create(buildData({ scorerId: SCORER, leagueId: LEAGUE_B }));

      const page = await repository.findPageOfScorer(LEAGUE_A, SCORER, OPEN, ALL, { page: 1, limit: 20 });

      expect(page.items.map(({ id }) => id)).toEqual([mine.id]);
      expect(page.total).toBe(1);
    });

    it('keeps only the games of the tournaments asked (the open ones)', async () => {
      const open = await repository.create(buildData({ scorerId: SCORER }));
      await repository.create(buildData({ scorerId: SCORER, tournamentId: OTHER_TOURNAMENT, startsAt: at(180) }));

      const page = await repository.findPageOfScorer(LEAGUE_A, SCORER, [TOURNAMENT], ALL, { page: 1, limit: 20 });

      expect(page.items.map(({ id }) => id)).toEqual([open.id]);
      expect(page.total).toBe(1);
    });

    it('keeps only the statuses asked', async () => {
      const scheduled = await repository.create(buildData({ scorerId: SCORER }));
      const returned = await storedWith(buildData({ scorerId: SCORER, startsAt: at(180) }), 'returned');
      await storedWith(buildData({ scorerId: SCORER, startsAt: at(360) }), 'postponed');
      await storedWith(buildData({ scorerId: SCORER, startsAt: at(540) }), 'published');

      const page = await repository.findPageOfScorer(
        LEAGUE_A,
        SCORER,
        OPEN,
        { statuses: ['scheduled', 'returned'] },
        { page: 1, limit: 20 },
      );

      expect(page.items.map(({ id }) => id)).toEqual([scheduled.id, returned.id]);
      expect(page.total).toBe(2);
    });

    it('answers the query of a scorer with an index scan, never a collection scan', async () => {
      await repository.create(buildData({ scorerId: SCORER }));

      const plan: unknown = await gameModel
        .find({
          leagueId: LEAGUE_A,
          scorerId: SCORER,
          tournamentId: mongoose.trusted({ $in: [new Types.ObjectId(TOURNAMENT)] }),
          status: mongoose.trusted({ $in: ['scheduled', 'returned', 'submitted'] }),
        })
        .sort({ startsAt: 1, _id: 1 })
        .explain('queryPlanner');

      expect(winningStagesOf(plan)).toContain('IXSCAN');
      expect(winningStagesOf(plan)).not.toContain('COLLSCAN');
    });
  });
});

describe('GamesRepository updates (integration)', () => {
  const ACTOR = new Types.ObjectId().toHexString();
  const CHANGED_AT = new Date('2027-03-01T18:30:00.000Z');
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

  function moveTo(game: GameRecord, startsAt: Date, reason = 'Fake reason: field maintenance'): GameChangeRecord {
    return {
      at: CHANGED_AT,
      actorId: ACTOR,
      field: 'startsAt',
      from: game.startsAt.toISOString(),
      to: startsAt.toISOString(),
      reason,
    };
  }

  function scheduleOf(game: GameRecord, startsAt: Date) {
    return { startsAt, venueId: game.venueId, homeEntryId: game.homeEntryId, awayEntryId: game.awayEntryId };
  }

  it('sets the new values, appends the history with its actor and moves to the next revision', async () => {
    const game = await repository.create(buildData());
    const change = moveTo(game, at(120));

    const updated = await repository.update(LEAGUE_A, TOURNAMENT, game.id, 1, scheduleOf(game, at(120)), [change]);

    expect(updated).toMatchObject({ id: game.id, startsAt: at(120), revision: 2, status: 'scheduled' });
    expect(updated?.changeHistory).toEqual([change]);
    const stored = await gameModel.collection.findOne({ _id: new Types.ObjectId(game.id) });
    expect(stored?.changeHistory).toEqual([
      expect.objectContaining({ actorId: new Types.ObjectId(ACTOR), field: 'startsAt', reason: change.reason }),
    ]);
  });

  it('keeps earlier history items and adds the new ones after them', async () => {
    const game = await repository.create(buildData());
    const first = await repository.update(LEAGUE_A, TOURNAMENT, game.id, 1, scheduleOf(game, at(120)), [
      moveTo(game, at(120)),
    ]);
    if (first === null) throw new Error('expected the first update to write');

    const second = await repository.update(LEAGUE_A, TOURNAMENT, game.id, 2, scheduleOf(first, at(240)), [
      moveTo(first, at(240)),
    ]);

    expect(second?.changeHistory.map(({ to }) => to)).toEqual([at(120).toISOString(), at(240).toISOString()]);
    expect(second?.revision).toBe(3);
  });

  it('writes nothing and returns null for a stale revision', async () => {
    const game = await repository.create(buildData());

    const updated = await repository.update(LEAGUE_A, TOURNAMENT, game.id, 2, scheduleOf(game, at(120)), [
      moveTo(game, at(120)),
    ]);

    expect(updated).toBeNull();
    expect(await repository.findById(LEAGUE_A, TOURNAMENT, game.id)).toEqual(game);
  });

  it('lets only one of two edits from the same revision write', async () => {
    const game = await repository.create(buildData());

    const results = await Promise.all([
      repository.update(LEAGUE_A, TOURNAMENT, game.id, 1, scheduleOf(game, at(120)), [moveTo(game, at(120))]),
      repository.update(LEAGUE_A, TOURNAMENT, game.id, 1, scheduleOf(game, at(240)), [moveTo(game, at(240))]),
    ]);

    expect(results.filter((result) => result === null)).toHaveLength(1);
    const stored = await repository.findById(LEAGUE_A, TOURNAMENT, game.id);
    expect(stored?.revision).toBe(2);
    expect(stored?.changeHistory).toHaveLength(1);
  });

  it('never updates a game through another league or tournament', async () => {
    const game = await repository.create(buildData());

    const otherLeague = await repository.update(LEAGUE_B, TOURNAMENT, game.id, 1, scheduleOf(game, at(120)), []);
    const otherTournament = await repository.update(
      LEAGUE_A,
      OTHER_TOURNAMENT,
      game.id,
      1,
      scheduleOf(game, at(120)),
      [],
    );

    expect(otherLeague).toBeNull();
    expect(otherTournament).toBeNull();
  });

  it('rejects a history reason longer than 300 characters with a validation error, writing nothing', async () => {
    const game = await repository.create(buildData());

    const error = await repository
      .update(LEAGUE_A, TOURNAMENT, game.id, 1, scheduleOf(game, at(120)), [moveTo(game, at(120), 'x'.repeat(301))])
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(mongoose.Error.ValidationError);
    expect((await repository.findById(LEAGUE_A, TOURNAMENT, game.id))?.revision).toBe(1);
  });

  it('rejects moving a scheduled game onto the venue and start of another one with a DuplicateKeyError', async () => {
    await repository.create(buildData({ venueId: VENUE }));
    const game = await repository.create(buildData({ venueId: VENUE, startsAt: at(240) }));

    const error = await repository
      .update(LEAGUE_A, TOURNAMENT, game.id, 1, scheduleOf(game, START), [moveTo(game, START)])
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(DuplicateKeyError);
  });

  it('writes the new status with its history item, and keeps the status when none is sent', async () => {
    const game = await repository.create(buildData());
    const change: GameChangeRecord = {
      at: CHANGED_AT,
      actorId: ACTOR,
      field: 'status',
      from: 'scheduled',
      to: 'postponed',
      reason: 'Fake reason: rain',
    };

    const postponed = await repository.update(
      LEAGUE_A,
      TOURNAMENT,
      game.id,
      1,
      { ...scheduleOf(game, game.startsAt), status: 'postponed' },
      [change],
    );
    const edited = await repository.update(LEAGUE_A, TOURNAMENT, game.id, 2, scheduleOf(game, at(60)), []);

    expect(postponed).toMatchObject({ status: 'postponed', startsAt: START, revision: 2, changeHistory: [change] });
    expect(edited).toMatchObject({ status: 'postponed', startsAt: at(60), revision: 3 });
  });

  it('rejects putting a postponed game back on the schedule at the venue and start of another scheduled game', async () => {
    const game = await repository.create(buildData({ venueId: VENUE }));
    await gameModel.updateOne({ _id: game.id }, { $set: { status: 'postponed' } }).exec();
    await repository.create(buildData({ venueId: VENUE }));

    const error = await repository
      .update(LEAGUE_A, TOURNAMENT, game.id, 1, { ...scheduleOf(game, START), status: 'scheduled' }, [])
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(DuplicateKeyError);
  });

  it('leaves the game itself out of the team and venue conflicts, but not the other games', async () => {
    const game = await repository.create(buildData({ venueId: VENUE }));
    const window = gameConflictWindow(at(60));
    const entries = [game.homeEntryId, game.awayEntryId];

    const teamSelf = await repository.findTeamConflict(LEAGUE_A, TOURNAMENT, entries, window, undefined, game.id);
    const venueSelf = await repository.findVenueConflict(LEAGUE_A, VENUE, window, undefined, game.id);
    const other = await repository.create(
      buildData({ venueId: VENUE, homeEntryId: game.awayEntryId, startsAt: at(90) }),
    );
    const teamOther = await repository.findTeamConflict(LEAGUE_A, TOURNAMENT, entries, window, undefined, game.id);
    const venueOther = await repository.findVenueConflict(LEAGUE_A, VENUE, window, undefined, game.id);

    expect(teamSelf).toBeNull();
    expect(venueSelf).toBeNull();
    expect(teamOther).toEqual({ id: other.id, tournamentId: TOURNAMENT });
    expect(venueOther).toEqual({ id: other.id, tournamentId: TOURNAMENT });
  });

  it('replaces the umpires when an update sends them, and keeps them when it does not', async () => {
    const umpire = new Types.ObjectId().toHexString();
    const game = await repository.create(buildData({ umpireIds: [umpire] }));
    const other = new Types.ObjectId().toHexString();

    const replaced = await repository.update(
      LEAGUE_A,
      TOURNAMENT,
      game.id,
      1,
      { ...scheduleOf(game, game.startsAt), umpireIds: [other] },
      [],
    );
    const kept = await repository.update(LEAGUE_A, TOURNAMENT, game.id, 2, scheduleOf(game, at(120)), [
      moveTo(game, at(120)),
    ]);

    expect(replaced).toMatchObject({ umpireIds: [other], revision: 2, changeHistory: [] });
    expect(kept).toMatchObject({ umpireIds: [other], revision: 3 });
  });
});

/** Name of the index of the winning plan of an `explain('queryPlanner')`, searched in its stages. */
function winningIndexOf(plan: unknown): string | undefined {
  const winning = findKey(plan, 'winningPlan');
  return typeof winning === 'object' ? findIndexName(winning) : undefined;
}

/** Every `stage` of the winning plan of an `explain('queryPlanner')`, from the root to the leaves. */
function winningStagesOf(plan: unknown): string[] {
  return stagesOf(findKey(plan, 'winningPlan'));
}

function stagesOf(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const own = 'stage' in value && typeof value.stage === 'string' ? [value.stage] : [];
  return [...own, ...Object.values(value).flatMap((child) => stagesOf(child))];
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
