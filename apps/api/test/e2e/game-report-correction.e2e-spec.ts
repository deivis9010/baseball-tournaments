import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
import { Clock } from '../../src/common/time/clock';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../src/core/audit-log/audit-log.service';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { UserRecord } from '../../src/core/users/users.types';
import { Appearance } from '../../src/modules/appearances/schemas/appearance.schema';
import { Category } from '../../src/modules/categories/schemas/category.schema';
import { GameReport } from '../../src/modules/game-reports/schemas/game-report.schema';
import { AppearancesService } from '../../src/modules/appearances/appearances.service';
import { GamesService } from '../../src/modules/games/games.service';
import { Game } from '../../src/modules/games/schemas/game.schema';
import { PlayerIdentity } from '../../src/modules/players/identity/schemas/player-identity.schema';
import { Player } from '../../src/modules/players/schemas/player.schema';
import { RosterEntry } from '../../src/modules/rosters/schemas/roster-entry.schema';
import { Season } from '../../src/modules/seasons/schemas/season.schema';
import { TeamEntry } from '../../src/modules/team-entries/schemas/team-entry.schema';
import { Team } from '../../src/modules/teams/schemas/team.schema';
import { Tournament } from '../../src/modules/tournaments/schemas/tournament.schema';
import { Venue } from '../../src/modules/venues/schemas/venue.schema';
import { buildCategoryInput } from '../builders/category.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildTeamInput } from '../builders/team.builder';
import { buildTournamentInput, type TournamentReferences } from '../builders/tournament.builder';
import { buildUserInput } from '../builders/user.builder';
import { buildVenueInput } from '../builders/venue.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';
import { FakeClock } from '../helpers/fake-clock';
import { UNTHROTTLED } from '../helpers/unthrottled';

const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
/** The tournaments of these tests run from March 1 to July 31 of this year. */
const SEASON_YEAR = 2027;
/** The games are on Sunday March 7; "today" in the league is Wednesday March 10. */
const GAME_DATE = '2027-03-07';
const TODAY = new Date('2027-03-10T18:00:00.000Z');
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };
const REASON = 'Fake reason: the sheet had one more home run in the 5th';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function idOf(body: unknown): string {
  if (!isRecord(body) || typeof body.id !== 'string') throw new Error('expected a body with an id');
  return body.id;
}

interface Account {
  readonly id: string;
  readonly token: string;
}

/** A tournament with two registered teams, a venue and two players on each roster. */
interface Fixture {
  readonly organizationId: string;
  readonly tournamentId: string;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  readonly venueId: string;
  readonly home: readonly [string, string];
  readonly away: readonly [string, string];
}

describe('Game report correction (e2e)', () => {
  let app: NestExpressApplication;
  let clock: FakeClock;
  let gameModel: Model<Game>;
  let reportModel: Model<GameReport>;
  let rosterModel: Model<RosterEntry>;
  let appearanceModel: Model<Appearance>;
  let auditLog: Model<AuditLog>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let organizationA: string;
  let organizationB: string;
  let board: Account;
  let referencesA: TournamentReferences;
  let scorer: Account;
  let fixture: Fixture;
  let gameId: string;

  function send(method: 'get' | 'put' | 'post' | 'patch', path: string, token: string | null): request.Test {
    const test = request(app.getHttpServer())[method](path);
    return token === null ? test : test.set('Authorization', `Bearer ${token}`);
  }

  function under(organizationId: string, resource: string): string {
    return `/api/organizations/${organizationId}/${resource}`;
  }

  function gamesOf(of: Pick<Fixture, 'organizationId' | 'tournamentId'> = fixture): string {
    return `${under(of.organizationId, 'tournaments')}/${of.tournamentId}/games`;
  }

  function reportOf(id: string = gameId, of: Pick<Fixture, 'organizationId' | 'tournamentId'> = fixture): string {
    return `${gamesOf(of)}/${id}/report`;
  }

  async function account(
    memberships: readonly { organizationId: string; role: string; teamId?: string }[],
  ): Promise<Account> {
    const user: UserRecord = await users.create(buildUserInput());
    for (const { organizationId, role, teamId } of memberships) {
      await organizations.addMembership(
        organizationId,
        { userId: user.id, role, ...(teamId === undefined ? {} : { scope: { type: 'team', id: teamId } }) },
        SYSTEM_CONTEXT,
      );
    }
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    return { id: user.id, token };
  }

  async function createIn(organizationId: string, token: string, resource: string, body: object): Promise<string> {
    const response = await send('post', under(organizationId, resource), token).send(body).expect(201);
    return idOf(response.body as unknown);
  }

  async function propose(of: Pick<Fixture, 'organizationId' | 'tournamentId'>, entryId: string, number: number) {
    const path = `${under(of.organizationId, 'tournaments')}/${of.tournamentId}/team-entries/${entryId}/roster-entries`;
    const response = await send('post', path, board.token)
      .send({ newPlayer: { firstName: 'Fake', lastName: `Player ${String(number)}` }, number, positions: [] })
      .expect(201);
    return idOf(response.body as unknown);
  }

  async function createFixture(): Promise<Fixture> {
    const organizationId = organizationA;
    const tournamentId = await createIn(
      organizationId,
      board.token,
      'tournaments',
      buildTournamentInput(referencesA, {}, SEASON_YEAR),
    );
    const homeTeamId = await createIn(organizationId, board.token, 'teams', buildTeamInput());
    const awayTeamId = await createIn(organizationId, board.token, 'teams', buildTeamInput());
    const register = (teamId: string): Promise<string> =>
      createIn(organizationId, board.token, `tournaments/${tournamentId}/team-entries`, { teamId });
    const homeEntryId = await register(homeTeamId);
    const awayEntryId = await register(awayTeamId);
    const of = { organizationId, tournamentId };
    return {
      organizationId,
      tournamentId,
      homeTeamId,
      awayTeamId,
      homeEntryId,
      awayEntryId,
      venueId: await createIn(organizationId, board.token, 'venues', buildVenueInput()),
      home: [await propose(of, homeEntryId, 1), await propose(of, homeEntryId, 2)],
      away: [await propose(of, awayEntryId, 1), await propose(of, awayEntryId, 2)],
    };
  }

  async function schedule(startDate: string, scorerId: string): Promise<string> {
    const response = await send('post', gamesOf(), board.token)
      .send({
        homeEntryId: fixture.homeEntryId,
        awayEntryId: fixture.awayEntryId,
        startDate,
        startTime: '10:00',
        venueId: fixture.venueId,
        scorerId,
      })
      .expect(201);
    return idOf(response.body as unknown);
  }

  async function setTournamentStatus(status: string): Promise<void> {
    await send('patch', `${under(organizationA, 'tournaments')}/${fixture.tournamentId}/status`, board.token)
      .send({ status })
      .expect(200);
  }

  /** A valid draft body: 5–3 in 7 innings, the first player of each side. */
  function draftBody(overrides: object = {}): object {
    return {
      result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
      participants: [
        { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[0], sheetNumber: '23/7' },
        { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[0] },
      ],
      ...overrides,
    };
  }

  /** Saves a draft of `id` and submits it as `by`: the game ends at revision 2, the version at revision 2. */
  async function captureAndSubmit(id: string, by: Account): Promise<void> {
    await send('put', reportOf(id), by.token).send(draftBody()).expect(200);
    await send('post', `${reportOf(id)}/submission`, by.token)
      .send({ gameRevision: 1, reportRevision: 1 })
      .expect(200);
  }

  function approve(id: string = gameId) {
    return send('post', `${reportOf(id)}/approval`, board.token).send({ gameRevision: 2, reportRevision: 2 });
  }

  /** A valid correction from revision 3 (the published game): 6–3 with the second home player instead of the first. */
  function correctionBody(overrides: object = {}): object {
    return {
      gameRevision: 3,
      result: { homeRuns: 6, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
      participants: [
        { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[1] },
        { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[0] },
      ],
      reason: REASON,
      ...overrides,
    };
  }

  function correct(token: string | null, body: object = correctionBody(), path = reportOf()) {
    return send('post', `${path}/correction`, token).send(body);
  }

  /** The roster entry ids of the game's appearances, sorted. */
  async function appearanceEntries(id: string = gameId): Promise<string[]> {
    const found = await appearanceModel
      .find({ gameId: new Types.ObjectId(id) })
      .lean()
      .exec();
    return found.map(({ rosterEntryId }) => String(rosterEntryId)).sort();
  }

  /** The status of each version of the game, by version number. */
  async function versionStatuses(id: string = gameId): Promise<string[]> {
    const found = await reportModel
      .find({ gameId: new Types.ObjectId(id) })
      .sort({ version: 1 })
      .lean()
      .exec();
    return found.map(({ version, status }) => `${String(version)}:${status}`);
  }

  /** The game as stored, read straight from MongoDB. */
  /** The last item of a stored game's history, narrowed from the raw document. */
  function lastHistoryItem(game: Record<string, unknown>): unknown {
    const history: unknown = game.changeHistory;
    if (!Array.isArray(history)) throw new Error('expected a history');
    const items: readonly unknown[] = history;
    return items.at(-1);
  }

  async function storedGame(id: string = gameId) {
    const stored = await gameModel.collection.findOne({ _id: new Types.ObjectId(id) });
    if (stored === null) throw new Error('expected the game');
    return stored;
  }

  beforeAll(async () => {
    clock = new FakeClock(TODAY);
    app = await createTestApp({
      config: { rateLimit: UNLIMITED },
      providers: [UNTHROTTLED, { provide: Clock, useValue: clock }],
    });
    gameModel = app.get<Model<Game>>(getModelToken(Game.name));
    reportModel = app.get<Model<GameReport>>(getModelToken(GameReport.name));
    rosterModel = app.get<Model<RosterEntry>>(getModelToken(RosterEntry.name));
    appearanceModel = app.get<Model<Appearance>>(getModelToken(Appearance.name));
    auditLog = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // The unique indexes back the 409 checks; transactions need the collections to exist.
    await Promise.all(
      [
        Appearance.name,
        GameReport.name,
        Game.name,
        RosterEntry.name,
        Player.name,
        PlayerIdentity.name,
        Venue.name,
        TeamEntry.name,
        Team.name,
        Tournament.name,
        Season.name,
        Category.name,
        Organization.name,
        Membership.name,
        User.name,
        AuditLog.name,
      ].map((name) => app.get<Model<unknown>>(getModelToken(name)).syncIndexes()),
    );
    organizationA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    organizationB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    board = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.BOARD }]);
    referencesA = {
      seasonId: await createIn(organizationA, board.token, 'seasons', { year: SEASON_YEAR }),
      categoryId: await createIn(organizationA, board.token, 'categories', buildCategoryInput()),
    };
  });

  beforeEach(async () => {
    clock.set(TODAY);
    await Promise.all([gameModel.deleteMany({}), reportModel.deleteMany({}), appearanceModel.deleteMany({})]);
    scorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);
    fixture = await createFixture();
    gameId = await schedule(GAME_DATE, scorer.id);
    await captureAndSubmit(gameId, scorer);
    await approve().expect(200);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('POST …/report/correction', () => {
    it('stores the correction as version 2 approved, supersedes version 1 and answers the game', async () => {
      const response = await correct(board.token).expect(200);

      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({
        report: { gameId, status: 'approved', version: 2, revision: 1, correctionReason: REASON },
        game: { status: 'published', revision: 4 },
      });
      expect(response.body).not.toHaveProperty('report.approvedBy');
      expect(response.body).not.toHaveProperty('report.submittedBy');
      expect(await versionStatuses()).toEqual(['1:superseded', '2:approved']);
      const v2 = await reportModel
        .findOne({ gameId: new Types.ObjectId(gameId), version: 2 })
        .lean()
        .exec();
      expect(String(v2?.submittedBy)).toBe(board.id);
      expect(String(v2?.approvedBy)).toBe(board.id);
    });

    it('replaces the appearances: the removed player is gone and the new one counts once', async () => {
      const before = await appearanceEntries();

      await correct(board.token).expect(200);

      expect(before).toEqual([fixture.home[0], fixture.away[0]].sort());
      expect(await appearanceEntries()).toEqual([fixture.home[1], fixture.away[0]].sort());
      const v2 = await reportModel.findOne({ version: 2 }).lean().exec();
      const reportIds = await appearanceModel.distinct('reportId', { gameId: new Types.ObjectId(gameId) });
      expect(reportIds.map(String)).toEqual([String(v2?._id)]);
    });

    it('replaces the result and adds a result history item 5-3 → 6-3 without the reason text', async () => {
      await correct(board.token).expect(200);

      const game = await storedGame();
      expect(JSON.parse(JSON.stringify(game))).toMatchObject({
        status: 'published',
        revision: 4,
        result: { homeRuns: 6, awayRuns: 3, inningsPlayed: 7, winnerEntryId: fixture.homeEntryId, version: 2 },
      });
      expect(lastHistoryItem(game)).toMatchObject({
        field: 'result',
        from: '5-3',
        to: '6-3',
        reason: 'resultCorrected',
        actorId: new Types.ObjectId(board.id),
      });
      expect(JSON.stringify(game.changeHistory)).not.toContain('Fake reason');
    });

    it('records game.resultCorrected with the parts that changed, never the reason', async () => {
      await correct(board.token).expect(200);

      const entry = await auditLog.findOne({ action: 'game.resultCorrected', entityId: gameId }).lean().exec();
      expect(JSON.parse(JSON.stringify(entry))).toMatchObject({
        actorType: 'user',
        actorId: board.id,
        organizationId: organizationA,
        entityType: 'game',
        changedFields: ['result', 'participants'],
      });
      expect(JSON.stringify(entry)).not.toContain('Fake reason');
    });

    it('shows the corrected result to a plain member and the new participants to a manager', async () => {
      const manager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);

      await correct(board.token).expect(200);
      const games = await send('get', gamesOf(), manager.token).expect(200);
      const participants = await send('get', `${gamesOf()}/${gameId}/participants`, manager.token).expect(200);

      expect((games.body as { items: object[] }).items[0]).toMatchObject({
        status: 'published',
        result: { homeRuns: 6, awayRuns: 3, winnerEntryId: fixture.homeEntryId },
        changeHistory: expect.arrayContaining([
          expect.objectContaining({ field: 'result', from: '5-3', to: '6-3', reason: 'resultCorrected' }),
        ]),
      });
      expect(participants.headers['cache-control']).toBe('no-store');
      expect(participants.body).toMatchObject({
        participants: [
          { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[1] },
          { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[0] },
        ],
      });
    });

    it('gives the board the corrected version as the report of the game', async () => {
      await correct(board.token).expect(200);

      const report = await send('get', reportOf(), board.token).expect(200);

      expect(report.headers['cache-control']).toBe('no-store');
      expect(report.body).toMatchObject({ version: 2, status: 'approved', correctionReason: REASON });
    });

    it('supersedes the first correction with a second one', async () => {
      await correct(board.token).expect(200);

      const second = await correct(
        board.token,
        correctionBody({ gameRevision: 4, result: { homeRuns: 7, awayRuns: 3, inningsPlayed: 8, type: 'regular' } }),
      ).expect(200);

      expect(second.body).toMatchObject({ report: { version: 3 }, game: { revision: 5 } });
      expect(await versionStatuses()).toEqual(['1:superseded', '2:superseded', '3:approved']);
      expect(lastHistoryItem(await storedGame())).toMatchObject({ from: '6-3', to: '7-3' });
      expect(await appearanceEntries()).toEqual([fixture.home[1], fixture.away[0]].sort());
    });

    it('lets a super admin correct it', async () => {
      const user: UserRecord = await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] }));
      const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });

      const response = await correct(token).expect(200);

      expect(response.body).toMatchObject({ report: { version: 2 }, game: { revision: 4 } });
    });

    it('corrects a game of a finished tournament', async () => {
      await setTournamentStatus('active');
      await setTournamentStatus('finished');

      const response = await correct(board.token).expect(200);

      expect(response.body).toMatchObject({ report: { version: 2, status: 'approved' } });
    });

    it('answers 409 TOURNAMENT_CLOSED in a cancelled tournament, writing nothing', async () => {
      await setTournamentStatus('cancelled');

      const response = await correct(board.token).expect(409);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_CLOSED' });
      expect(await versionStatuses()).toEqual(['1:approved']);
    });

    it.each([
      ['without a reason', { reason: undefined }],
      ['with a reason of only spaces', { reason: '   ' }],
    ])('answers 400 GAME_REASON_REQUIRED %s, writing nothing', async (_case, change) => {
      const response = await correct(board.token, correctionBody(change)).expect(400);

      expect(response.body).toMatchObject({ code: 'GAME_REASON_REQUIRED' });
      expect(await storedGame()).toMatchObject({ revision: 3 });
    });

    it.each([
      ['with a reason over 300 characters', { reason: 'x'.repeat(301) }],
      ['without the game revision', { gameRevision: undefined }],
      ['with the draft revision', { revision: 1 }],
      [
        'with a client player id and number',
        {
          participants: [
            {
              teamEntryId: '665f1c2e8a1b2c3d4e5f6a01',
              rosterEntryId: '665f1c2e8a1b2c3d4e5f6a02',
              playerId: '665f1c2e8a1b2c3d4e5f6a03',
              number: 99,
            },
          ],
        },
      ],
      ['with runs over 99', { result: { homeRuns: 100, awayRuns: 3, inningsPlayed: 7, type: 'regular' } }],
    ])('answers 400 VALIDATION_FAILED %s', async (_case, change) => {
      const response = await correct(board.token, correctionBody(change)).expect(400);

      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 400 GAME_CORRECTION_UNCHANGED to the published report as it is', async () => {
      const response = await correct(
        board.token,
        correctionBody({
          result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
          participants: [
            { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[0], sheetNumber: '23/7' },
            { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[0] },
          ],
        }),
      ).expect(400);

      expect(response.body).toMatchObject({ code: 'GAME_CORRECTION_UNCHANGED' });
      expect(await versionStatuses()).toEqual(['1:approved']);
    });

    it('answers 409 GAME_REVISION_CONFLICT to a stale game revision', async () => {
      const response = await correct(board.token, correctionBody({ gameRevision: 2 })).expect(409);

      expect(response.body).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
    });

    it('answers 409 GAME_STATUS_TRANSITION_INVALID to a game that is not published', async () => {
      const submitted = await schedule('2027-03-06', scorer.id);
      await captureAndSubmit(submitted, scorer);

      const response = await correct(board.token, correctionBody({ gameRevision: 2 }), reportOf(submitted)).expect(409);

      expect(response.body).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID' });
      expect(await versionStatuses(submitted)).toEqual(['1:submitted']);
    });

    it('answers 409 GAME_PARTICIPANT_INVALID to a player released before the game, writing nothing', async () => {
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.home[1]) },
        { $set: { status: 'released', active: false, to: '2027-03-06' } },
      );

      const response = await correct(board.token).expect(409);

      expect(response.body).toMatchObject({
        code: 'GAME_PARTICIPANT_INVALID',
        details: { rosterEntryId: fixture.home[1] },
      });
      expect(await appearanceEntries()).toEqual([fixture.home[0], fixture.away[0]].sort());
    });

    it('answers 400 GAME_PARTICIPANTS_INVALID to a player marked on both sides', async () => {
      const home = await rosterModel.collection.findOne({ _id: new Types.ObjectId(fixture.home[1]) });
      if (home === null) throw new Error('expected the home entry');
      // A transfer: released on the game day (still on the roster that day), then on the away roster.
      await rosterModel.collection.updateOne(
        { _id: home._id },
        { $set: { status: 'released', active: false, to: GAME_DATE } },
      );
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.away[1]) },
        { $set: { playerId: home.playerId } },
      );

      const response = await correct(
        board.token,
        correctionBody({
          participants: [
            { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[1] },
            { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[1] },
          ],
        }),
      ).expect(400);

      expect(response.body).toMatchObject({
        code: 'GAME_PARTICIPANTS_INVALID',
        details: { rosterEntryIds: [fixture.home[1], fixture.away[1]] },
      });
    });

    it('answers 403 FORBIDDEN to the scorer, a manager and the board of another league', async () => {
      const manager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);
      const otherBoard = await account([{ organizationId: organizationB, role: LEAGUE_ROLES.BOARD }]);

      const responses = [await correct(scorer.token), await correct(manager.token), await correct(otherBoard.token)];

      for (const response of responses) {
        expect(response.status).toBe(403);
        expectErrorBody(response.body, 'FORBIDDEN');
      }
      expect(await versionStatuses()).toEqual(['1:approved']);
    });

    it('answers 404 through another league’s route to a game of this one', async () => {
      const bothBoards = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.BOARD },
        { organizationId: organizationB, role: LEAGUE_ROLES.BOARD },
      ]);

      const response = await correct(
        bothBoards.token,
        correctionBody(),
        reportOf(gameId, { ...fixture, organizationId: organizationB }),
      ).expect(404);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
    });

    it('answers 401 without a session', async () => {
      const response = await correct(null).expect(401);

      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('accepts one of two corrections sent at once', async () => {
      const responses = await Promise.all([correct(board.token), correct(board.token)]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(await versionStatuses()).toEqual(['1:superseded', '2:approved']);
      expect(await auditLog.countDocuments({ action: 'game.resultCorrected', entityId: gameId })).toBe(1);
    });
  });

  describe('POST …/report/correction, in one transaction', () => {
    /** Version 1 approved, its appearances, its result and no correction audited. */
    async function expectUntouched(auditCount: number): Promise<void> {
      expect(await versionStatuses()).toEqual(['1:approved']);
      expect(await appearanceEntries()).toEqual([fixture.home[0], fixture.away[0]].sort());
      expect(await storedGame()).toMatchObject({ revision: 3, result: { homeRuns: 5, awayRuns: 3, version: 1 } });
      expect(await auditLog.countDocuments()).toBe(auditCount);
    }

    it('leaves everything as it was when the game update fails after the appearances', async () => {
      const before = await auditLog.countDocuments();
      const replace = jest.spyOn(app.get(AppearancesService), 'replaceForGame');
      jest
        .spyOn(app.get(GamesService), 'markResultCorrected')
        .mockRejectedValueOnce(new Error('Fake failure after the appearances'));

      await correct(board.token).expect(500);

      expect(replace).toHaveBeenCalledTimes(1);
      await expectUntouched(before);
    });

    it('rolls everything back when the audit entry, the last write, fails', async () => {
      const before = await auditLog.countDocuments();
      jest
        .spyOn(app.get(AuditLogService), 'record')
        .mockRejectedValueOnce(new Error('Fake failure of the audit write'));

      await correct(board.token).expect(500);

      await expectUntouched(before);
    });
  });

  describe('POST …/report/correction, edge cases', () => {
    it('accepts a reason of exactly 300 characters and stores it trimmed', async () => {
      const reason = 'y'.repeat(300);

      const response = await correct(board.token, correctionBody({ reason: `  ${reason}  ` })).expect(200);

      expect(response.body).toMatchObject({ report: { correctionReason: reason } });
      const v2 = await reportModel
        .findOne({ gameId: new Types.ObjectId(gameId), version: 2 })
        .lean()
        .exec();
      expect(v2?.correctionReason).toBe(reason);
    });

    it('answers 400 VALIDATION_FAILED to a null reason', async () => {
      const response = await correct(board.token, correctionBody({ reason: null })).expect(400);

      expectErrorBody(response.body, 'VALIDATION_FAILED');
      expect(await versionStatuses()).toEqual(['1:approved']);
    });

    it('answers 400 VALIDATION_FAILED to a participant carrying a client player id, writing nothing', async () => {
      const response = await correct(
        board.token,
        correctionBody({
          participants: [
            { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[1], playerId: fixture.home[0] },
            { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[0] },
          ],
        }),
      ).expect(400);

      expectErrorBody(response.body, 'VALIDATION_FAILED');
      expect(await versionStatuses()).toEqual(['1:approved']);
    });

    it('copies the player and the number of each participant from the roster', async () => {
      await correct(board.token).expect(200);

      const v2 = await reportModel
        .findOne({ gameId: new Types.ObjectId(gameId), version: 2 })
        .lean()
        .exec();
      const entry = await rosterModel.collection.findOne({ _id: new Types.ObjectId(fixture.home[1]) });
      const home = v2?.participants.find(({ rosterEntryId }) => String(rosterEntryId) === fixture.home[1]);
      expect(String(home?.playerId)).toBe(String(entry?.playerId));
      expect(home?.number).toBe(entry?.number);
    });

    it('keeps exactly one approved version, one appearance per participant, after two parallel corrections', async () => {
      const responses = await Promise.all([correct(board.token), correct(board.token)]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      const versions = await reportModel
        .find({ gameId: new Types.ObjectId(gameId) })
        .lean()
        .exec();
      expect(versions.map(({ version }) => version).sort()).toEqual([1, 2]);
      expect(versions.filter(({ status }) => status === 'approved')).toHaveLength(1);
      expect(await appearanceEntries()).toEqual([fixture.home[1], fixture.away[0]].sort());
      expect(await storedGame()).toMatchObject({ revision: 4, result: { homeRuns: 6, version: 2 } });
    });

    it('records a participants-only correction with the same score on both sides of the history', async () => {
      const body = correctionBody({ result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular' } });

      await correct(board.token, body).expect(200);

      expect(lastHistoryItem(await storedGame())).toMatchObject({ field: 'result', from: '5-3', to: '5-3' });
      const entry = await auditLog.findOne({ action: 'game.resultCorrected', entityId: gameId }).lean().exec();
      expect(entry?.changedFields).toEqual(['participants']);
    });

    it('never sends the reason text in the games list or the participants of the game', async () => {
      const manager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);
      await correct(board.token).expect(200);

      const games = await send('get', gamesOf(), board.token).expect(200);
      const participants = await send('get', `${gamesOf()}/${gameId}/participants`, manager.token).expect(200);

      expect(JSON.stringify(games.body)).not.toContain('Fake reason');
      expect(JSON.stringify(participants.body)).not.toContain('Fake reason');
    });

    it('shows the reason to the assigned scorer through the report of the game', async () => {
      await correct(board.token).expect(200);

      const report = await send('get', reportOf(), scorer.token).expect(200);

      expect(report.body).toMatchObject({ version: 2, correctionReason: REASON });
    });

    it('answers 403 FORBIDDEN to the report of a corrected game for a manager and another scorer', async () => {
      const manager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);
      const otherScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);
      await correct(board.token).expect(200);

      const responses = [
        await send('get', reportOf(), manager.token),
        await send('get', reportOf(), otherScorer.token),
      ];

      for (const response of responses) {
        expect(response.status).toBe(403);
        expectErrorBody(response.body, 'FORBIDDEN');
      }
    });

    it('answers 409 TOURNAMENT_CLOSED in a tournament cancelled after it started, keeping the appearances', async () => {
      await setTournamentStatus('active');
      await setTournamentStatus('cancelled');

      const response = await correct(board.token).expect(409);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_CLOSED' });
      expect(await appearanceEntries()).toEqual([fixture.home[0], fixture.away[0]].sort());
    });
  });
});
