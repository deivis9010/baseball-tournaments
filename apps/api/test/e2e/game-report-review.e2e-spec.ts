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
const COMMENT = 'Fake comment: the away team had another player';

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

describe('Game report review (e2e)', () => {
  let app: NestExpressApplication;
  let clock: FakeClock;
  let gameModel: Model<Game>;
  let reportModel: Model<GameReport>;
  let rosterModel: Model<RosterEntry>;
  let appearanceModel: Model<Appearance>;
  let auditLog: Model<AuditLog>;
  let membershipModel: Model<Membership>;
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

  function returnReport(token: string | null, body: object = { gameRevision: 2, reportRevision: 2, comment: COMMENT }) {
    return send('post', `${reportOf()}/return`, token).send(body);
  }

  function approve(token: string | null, body: object = { gameRevision: 2, reportRevision: 2 }, path = reportOf()) {
    return send('post', `${path}/approval`, token).send(body);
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
    membershipModel = app.get<Model<Membership>>(getModelToken(Membership.name));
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
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('POST …/report/return', () => {
    it('returns the version with the comment and the game as returned at its next revision', async () => {
      const response = await returnReport(board.token).expect(200);

      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({
        report: { gameId, status: 'returned', version: 1, revision: 3, reviewComment: COMMENT },
        game: { status: 'returned', revision: 3 },
      });
      const game = await storedGame();
      expect(game).toMatchObject({ status: 'returned', revision: 3 });
      expect(lastHistoryItem(game)).toMatchObject({
        field: 'status',
        from: 'submitted',
        to: 'returned',
        reason: 'resultReturned',
        actorId: new Types.ObjectId(board.id),
      });
      expect(JSON.stringify(game.changeHistory)).not.toContain('Fake comment');
    });

    it('records gameReport.returned with the field names, never the comment', async () => {
      const response = await returnReport(board.token).expect(200);

      const body = response.body as { report: { id: string } };
      const entry = await auditLog.findOne({ action: 'gameReport.returned', entityId: body.report.id }).lean().exec();
      expect(JSON.parse(JSON.stringify(entry))).toMatchObject({
        actorType: 'user',
        actorId: board.id,
        organizationId: organizationA,
        entityType: 'gameReport',
        changedFields: ['status', 'reviewComment'],
      });
      expect(JSON.stringify(entry)).not.toContain('Fake comment');
    });

    it('shows the game under "returned" in the scorer’s games', async () => {
      await returnReport(board.token).expect(200);

      const mine = await send('get', under(organizationA, 'my-games'), scorer.token).expect(200);

      expect(mine.body).toMatchObject({ items: [{ id: gameId, status: 'returned', revision: 3 }] });
    });

    it.each([
      ['without a comment', { gameRevision: 2, reportRevision: 2 }],
      ['with a comment of only spaces', { gameRevision: 2, reportRevision: 2, comment: '   ' }],
    ])('answers 400 GAME_REASON_REQUIRED %s, writing nothing', async (_case, body) => {
      const response = await returnReport(board.token, body).expect(400);

      expect(response.body).toMatchObject({ code: 'GAME_REASON_REQUIRED' });
      expect(await storedGame()).toMatchObject({ status: 'submitted', revision: 2 });
    });

    it.each([
      ['without revisions', { comment: COMMENT }],
      ['with a comment over 500 characters', { gameRevision: 2, reportRevision: 2, comment: 'x'.repeat(501) }],
      ['with an unknown field', { gameRevision: 2, reportRevision: 2, comment: COMMENT, status: 'published' }],
    ])('answers 400 VALIDATION_FAILED %s', async (_case, body) => {
      const response = await returnReport(board.token, body).expect(400);

      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 409 GAME_REVISION_CONFLICT to a stale game revision', async () => {
      const response = await returnReport(board.token, { gameRevision: 1, reportRevision: 2, comment: COMMENT });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT to a stale version revision', async () => {
      const response = await returnReport(board.token, { gameRevision: 2, reportRevision: 1, comment: COMMENT });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'GAME_REPORT_REVISION_CONFLICT' });
      expect(await reportModel.countDocuments({ status: 'submitted' })).toBe(1);
    });

    it('answers 409 GAME_STATUS_TRANSITION_INVALID to a returned game and to a scheduled one', async () => {
      await returnReport(board.token).expect(200);
      const scheduled = await schedule('2027-03-06', scorer.id);

      const again = await returnReport(board.token, { gameRevision: 3, reportRevision: 3, comment: COMMENT });
      const ofScheduled = await send('post', `${reportOf(scheduled)}/return`, board.token).send({
        gameRevision: 1,
        reportRevision: 1,
        comment: COMMENT,
      });

      expect(again.status).toBe(409);
      expect(again.body).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID' });
      expect(ofScheduled.status).toBe(409);
      expect(ofScheduled.body).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID' });
    });

    it('answers 403 FORBIDDEN to the assigned scorer and to a manager', async () => {
      const manager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);

      const ofScorer = await returnReport(scorer.token).expect(403);
      const ofManager = await returnReport(manager.token).expect(403);

      expectErrorBody(ofScorer.body, 'FORBIDDEN');
      expectErrorBody(ofManager.body, 'FORBIDDEN');
    });

    it('answers 403 FORBIDDEN to the board of another league', async () => {
      const otherBoard = await account([{ organizationId: organizationB, role: LEAGUE_ROLES.BOARD }]);

      const response = await returnReport(otherBoard.token).expect(403);

      expectErrorBody(response.body, 'FORBIDDEN');
    });

    it('answers 404 through another league’s route to a game of this one', async () => {
      const bothBoards = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.BOARD },
        { organizationId: organizationB, role: LEAGUE_ROLES.BOARD },
      ]);

      const response = await send(
        'post',
        `${reportOf(gameId, { ...fixture, organizationId: organizationB })}/return`,
        bothBoards.token,
      )
        .send({ gameRevision: 2, reportRevision: 2, comment: COMMENT })
        .expect(404);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
    });

    it('answers 401 without a session', async () => {
      const response = await returnReport(null).expect(401);

      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });
  });

  describe('POST …/report/approval', () => {
    it('approves the version, publishes the game with its result and counts one appearance per participant', async () => {
      const response = await approve(board.token).expect(200);

      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({
        report: { gameId, status: 'approved', version: 1, revision: 3 },
        game: { status: 'published', revision: 3 },
      });
      const game = await storedGame();
      expect(JSON.parse(JSON.stringify(game))).toMatchObject({
        status: 'published',
        revision: 3,
        result: {
          homeRuns: 5,
          awayRuns: 3,
          inningsPlayed: 7,
          type: 'regular',
          winnerEntryId: fixture.homeEntryId,
          version: 1,
          publishedAt: TODAY.toISOString(),
        },
      });
      expect(lastHistoryItem(game)).toMatchObject({
        from: 'submitted',
        to: 'published',
        reason: 'resultPublished',
      });
      const appearances = await appearanceModel
        .find({ gameId: new Types.ObjectId(gameId) })
        .lean()
        .exec();
      expect(appearances).toHaveLength(2);
      expect(JSON.parse(JSON.stringify(appearances))).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ rosterEntryId: fixture.home[0], type: 'scoresheet', gameDate: GAME_DATE }),
          expect.objectContaining({ rosterEntryId: fixture.away[0], type: 'scoresheet', gameDate: GAME_DATE }),
        ]),
      );
      const report = await reportModel.findOne({ status: 'approved' }).lean().exec();
      expect(String(report?.approvedBy)).toBe(board.id);
      expect(report?.approvedAt).toEqual(TODAY);
      expect(response.body).not.toHaveProperty('report.approvedBy');
    });

    it('records game.published without a reason when another account submitted', async () => {
      await approve(board.token).expect(200);

      const entry = await auditLog.findOne({ action: 'game.published', entityId: gameId }).lean().exec();
      expect(JSON.parse(JSON.stringify(entry))).toMatchObject({
        actorId: board.id,
        organizationId: organizationA,
        entityType: 'game',
        changedFields: ['status', 'result'],
      });
      expect(entry).not.toHaveProperty('reason');
    });

    it('records the reason selfApproved when a board member approves the result they submitted', async () => {
      const boardScorer = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.BOARD },
        { organizationId: organizationA, role: LEAGUE_ROLES.SCORER },
      ]);
      const own = await schedule('2027-03-06', boardScorer.id);
      await captureAndSubmit(own, boardScorer);

      await approve(boardScorer.token, undefined, reportOf(own)).expect(200);

      const entry = await auditLog.findOne({ action: 'game.published', entityId: own }).lean().exec();
      expect(entry).toMatchObject({ reason: 'selfApproved' });
    });

    it('answers 409 GAME_PARTICIPANT_INVALID when a player was released before the game since the submission', async () => {
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.away[0]) },
        { $set: { status: 'released', active: false, to: '2027-03-06' } },
      );

      const response = await approve(board.token).expect(409);

      expect(response.body).toMatchObject({
        code: 'GAME_PARTICIPANT_INVALID',
        details: { rosterEntryId: fixture.away[0] },
      });
      expect(await storedGame()).toMatchObject({ status: 'submitted', revision: 2 });
      expect(await reportModel.countDocuments({ status: 'submitted' })).toBe(1);
      expect(await appearanceModel.countDocuments()).toBe(0);
    });

    it('answers 409 TOURNAMENT_CLOSED in a finished tournament', async () => {
      await setTournamentStatus('active');
      await setTournamentStatus('finished');

      const response = await approve(board.token).expect(409);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_CLOSED' });
    });

    it('accepts one of two approvals sent at once and counts the appearances once', async () => {
      const responses = await Promise.all([approve(board.token), approve(board.token)]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(responses.find(({ status }) => status === 409)?.body).toHaveProperty('code');
      expect(await appearanceModel.countDocuments()).toBe(2);
      expect(await storedGame()).toMatchObject({ status: 'published', revision: 3 });
    });

    it('answers 409 to stale revisions and to a game that is not submitted', async () => {
      const staleGame = await approve(board.token, { gameRevision: 1, reportRevision: 2 });
      const staleReport = await approve(board.token, { gameRevision: 2, reportRevision: 1 });
      await returnReport(board.token).expect(200);
      const ofReturned = await approve(board.token, { gameRevision: 3, reportRevision: 3 });

      expect([staleGame.status, staleReport.status, ofReturned.status]).toEqual([409, 409, 409]);
      expect(staleGame.body).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
      expect(staleReport.body).toMatchObject({ code: 'GAME_REPORT_REVISION_CONFLICT' });
      expect(ofReturned.body).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID' });
    });

    it('answers 403 FORBIDDEN to the assigned scorer', async () => {
      const response = await approve(scorer.token).expect(403);

      expectErrorBody(response.body, 'FORBIDDEN');
    });

    it('answers 401 without a session and 400 to a body without revisions', async () => {
      const anonymous = await approve(null).expect(401);
      const invalid = await approve(board.token, {}).expect(400);

      expectErrorBody(anonymous.body, 'UNAUTHENTICATED');
      expectErrorBody(invalid.body, 'VALIDATION_FAILED');
    });
  });

  describe('visibility of a published game', () => {
    it('shows the result in the games list to a plain member only once published', async () => {
      const manager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.awayTeamId },
      ]);
      const before = await send('get', gamesOf(), manager.token).expect(200);

      await approve(board.token).expect(200);
      const after = await send('get', gamesOf(), manager.token).expect(200);

      expect((before.body as { items: object[] }).items[0]).not.toHaveProperty('result');
      expect((after.body as { items: object[] }).items[0]).toMatchObject({
        status: 'published',
        result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular', winnerEntryId: fixture.homeEntryId },
      });
      const result = (after.body as { items: { result: object }[] }).items[0]?.result;
      expect(result).not.toHaveProperty('reportId');
      expect(result).not.toHaveProperty('version');
    });

    it('lists the participants to the board, a scorer of the league and a manager of either team, no-store', async () => {
      await approve(board.token).expect(200);
      const otherScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);
      const homeManager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);
      const path = `${gamesOf()}/${gameId}/participants`;

      const responses = await Promise.all(
        [board, otherScorer, homeManager].map(({ token }) => send('get', path, token).expect(200)),
      );

      for (const response of responses) {
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.body).toMatchObject({
          gameId,
          participants: [
            { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[0], number: 1, sheetNumber: '23/7' },
            { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[0], number: 1 },
          ],
        });
      }
    });

    it('answers 403 FORBIDDEN to a manager of another team', async () => {
      await approve(board.token).expect(200);
      const otherTeam = await createIn(organizationA, board.token, 'teams', buildTeamInput());
      const manager = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: otherTeam }]);

      const response = await send('get', `${gamesOf()}/${gameId}/participants`, manager.token).expect(403);

      expectErrorBody(response.body, 'FORBIDDEN');
    });

    it('answers 404 to the participants through another league’s route, without any participant', async () => {
      await approve(board.token).expect(200);
      const bothBoards = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.BOARD },
        { organizationId: organizationB, role: LEAGUE_ROLES.BOARD },
      ]);
      const path = `${gamesOf({ ...fixture, organizationId: organizationB })}/${gameId}/participants`;

      const response = await send('get', path, bothBoards.token).expect(404);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(response.body).not.toHaveProperty('participants');
    });

    it('answers 404 GAME_REPORT_NOT_FOUND before the game is published, and 401 without a session', async () => {
      const notPublished = await send('get', `${gamesOf()}/${gameId}/participants`, board.token).expect(404);
      const anonymous = await send('get', `${gamesOf()}/${gameId}/participants`, null).expect(401);

      expect(notPublished.body).toMatchObject({ code: 'GAME_REPORT_NOT_FOUND' });
      expectErrorBody(anonymous.body, 'UNAUTHENTICATED');
    });
  });

  describe('return, correct, resubmit and approve', () => {
    it('keeps the board’s comment on the new draft and publishes version 2', async () => {
      await returnReport(board.token).expect(200);

      await send('put', reportOf(), scorer.token)
        .send(draftBody({ result: { homeRuns: 6, awayRuns: 3, inningsPlayed: 7, type: 'regular' } }))
        .expect(200);
      const draft = await send('get', reportOf(), scorer.token).expect(200);
      const resubmitted = await send('post', `${reportOf()}/submission`, scorer.token)
        .send({ gameRevision: 3, reportRevision: 1 })
        .expect(200);
      const approved = await approve(board.token, { gameRevision: 4, reportRevision: 2 }).expect(200);

      expect(draft.body).toMatchObject({ status: 'draft', reviewComment: COMMENT });
      expect(resubmitted.body).toMatchObject({ report: { version: 2 }, game: { status: 'submitted', revision: 4 } });
      expect(approved.body).toMatchObject({
        report: { version: 2, status: 'approved' },
        game: { status: 'published' },
      });
      expect((await storedGame()).result).toMatchObject({ homeRuns: 6, version: 2 });
      expect(await reportModel.countDocuments({ status: 'returned' })).toBe(1);
      expect(await appearanceModel.countDocuments()).toBe(2);
    });
  });

  describe('a new scorer for a returned game', () => {
    const GAME_REVISION_RETURNED = 3;

    function reassign(token: string, body: object, path = `${gamesOf()}/${gameId}`) {
      return send('patch', path, token).send(body);
    }

    async function scorerIdOf(): Promise<string | undefined> {
      return (await gameModel.findById(gameId).lean().exec())?.scorerId?.toString();
    }

    /** Returns the game, then the old scorer saves a draft of 6–3 and loses the scorer role. */
    async function returnedWithAStrandedDraft(): Promise<void> {
      await returnReport(board.token).expect(200);
      await send('put', reportOf(), scorer.token)
        .send(draftBody({ result: { homeRuns: 6, awayRuns: 3, inningsPlayed: 7, type: 'regular' } }))
        .expect(200);
      await membershipModel.deleteOne({ userId: scorer.id, organizationId: organizationA }).exec();
    }

    it('lets the board replace the scorer; the new one reads the draft, saves it and resubmits', async () => {
      await returnedWithAStrandedDraft();
      const newScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);

      const reassigned = await reassign(board.token, {
        revision: GAME_REVISION_RETURNED,
        scorerId: newScorer.id,
      }).expect(200);
      const draft = await send('get', reportOf(), newScorer.token).expect(200);
      const ofOldScorer = await send('get', reportOf(), scorer.token).expect(403);
      const saved = await send('put', reportOf(), newScorer.token)
        .send({
          ...draftBody({ result: { homeRuns: 7, awayRuns: 3, inningsPlayed: 7, type: 'regular' } }),
          revision: 1,
        })
        .expect(200);
      const resubmitted = await send('post', `${reportOf()}/submission`, newScorer.token)
        .send({ gameRevision: GAME_REVISION_RETURNED + 1, reportRevision: 2 })
        .expect(200);

      expect(reassigned.body).toMatchObject({
        status: 'returned',
        revision: GAME_REVISION_RETURNED + 1,
        scorer: { userId: newScorer.id },
      });
      expect(draft.body).toMatchObject({
        status: 'draft',
        revision: 1,
        result: { homeRuns: 6 },
        reviewComment: COMMENT,
      });
      expectErrorBody(ofOldScorer.body, 'FORBIDDEN');
      expect(saved.body).toMatchObject({ status: 'draft', revision: 2, result: { homeRuns: 7 } });
      expect(resubmitted.body).toMatchObject({ report: { version: 2 }, game: { status: 'submitted' } });
      expect(await scorerIdOf()).toBe(newScorer.id);
      // The scorer change adds no history item: the last one is still the resubmission.
      expect(lastHistoryItem(await storedGame())).toMatchObject({ field: 'status', to: 'submitted' });
      expect(await auditLog.countDocuments({ action: 'game.updated', entityId: gameId })).toBe(1);
    });

    it('answers 409 GAME_RESULT_LOCKED to another field, a reason or a removal of the scorer', async () => {
      await returnReport(board.token).expect(200);
      const newScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);
      const revision = GAME_REVISION_RETURNED;

      const responses = await Promise.all(
        [
          { revision, scorerId: newScorer.id, venueId: fixture.venueId },
          { revision, scorerId: newScorer.id, umpireIds: [] },
          { revision, scorerId: newScorer.id, reason: 'Fake reason: the scorer left' },
          { revision, scorerId: null },
          { revision, venueId: fixture.venueId },
        ].map(async (body) => (await reassign(board.token, body)).body as unknown),
      );

      for (const body of responses) expect(body).toStrictEqual({ code: 'GAME_RESULT_LOCKED' });
      expect(await storedGame()).toMatchObject({ status: 'returned', revision: GAME_REVISION_RETURNED });
      expect(await scorerIdOf()).toBe(scorer.id);
    });

    it('answers 409 GAME_SCORER_INVALID for an account that is not a scorer of the league', async () => {
      await returnReport(board.token).expect(200);
      const notAScorer = await account([{ organizationId: organizationB, role: LEAGUE_ROLES.SCORER }]);

      const response = await reassign(board.token, { revision: GAME_REVISION_RETURNED, scorerId: notAScorer.id });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_SCORER_INVALID' });
    });

    it('answers 409 GAME_REVISION_CONFLICT to a stale revision', async () => {
      await returnReport(board.token).expect(200);
      const newScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);

      const response = await reassign(board.token, { revision: 2, scorerId: newScorer.id });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_REVISION_CONFLICT' });
    });

    it('answers 409 GAME_RESULT_LOCKED to a new scorer of a submitted or published game', async () => {
      const newScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);

      const ofSubmitted = await reassign(board.token, { revision: 2, scorerId: newScorer.id });
      await approve(board.token).expect(200);
      const ofPublished = await reassign(board.token, { revision: 3, scorerId: newScorer.id });

      expect(ofSubmitted.status).toBe(409);
      expect(ofSubmitted.body).toStrictEqual({ code: 'GAME_RESULT_LOCKED' });
      expect(ofPublished.status).toBe(409);
      expect(ofPublished.body).toStrictEqual({ code: 'GAME_RESULT_LOCKED' });
    });

    it('lets a super admin without a membership replace the scorer', async () => {
      await returnReport(board.token).expect(200);
      const newScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);
      const admin = await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] }));
      const { token } = await app.get(AccessTokenService).sign({ sub: admin.id, tv: admin.tokenVersion });

      const response = await reassign(token, { revision: GAME_REVISION_RETURNED, scorerId: newScorer.id }).expect(200);

      expect(response.body).toMatchObject({ status: 'returned', scorer: { userId: newScorer.id } });
      expect(await scorerIdOf()).toBe(newScorer.id);
    });

    it('answers 400 VALIDATION_FAILED to an unknown field before the lock, writing nothing', async () => {
      await returnReport(board.token).expect(200);
      const newScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);

      const response = await reassign(board.token, {
        revision: GAME_REVISION_RETURNED,
        scorerId: newScorer.id,
        status: 'scheduled',
      }).expect(400);

      expectErrorBody(response.body, 'VALIDATION_FAILED');
      expect(await storedGame()).toMatchObject({ status: 'returned', revision: GAME_REVISION_RETURNED });
      expect(await scorerIdOf()).toBe(scorer.id);
    });

    it('takes a reason of only spaces as no reason and replaces the scorer', async () => {
      await returnReport(board.token).expect(200);
      const newScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);

      await reassign(board.token, { revision: GAME_REVISION_RETURNED, scorerId: newScorer.id, reason: '   ' }).expect(
        200,
      );

      expect(await scorerIdOf()).toBe(newScorer.id);
    });

    it('answers 409 GAME_SCORER_INVALID for a member of the league who is not a scorer', async () => {
      await returnReport(board.token).expect(200);
      const manager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);

      const response = await reassign(board.token, { revision: GAME_REVISION_RETURNED, scorerId: manager.id });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_SCORER_INVALID' });
      expect(await scorerIdOf()).toBe(scorer.id);
    });

    it('moves the game under "returned" to the new scorer’s games and out of the old one’s', async () => {
      await returnReport(board.token).expect(200);
      const newScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);
      await reassign(board.token, { revision: GAME_REVISION_RETURNED, scorerId: newScorer.id }).expect(200);

      const ofNew = await send('get', `${under(organizationA, 'my-games')}?status=returned`, newScorer.token).expect(
        200,
      );
      const ofOld = await send('get', under(organizationA, 'my-games'), scorer.token).expect(200);

      expect(ofNew.body).toMatchObject({ items: [{ id: gameId, status: 'returned', revision: 4 }] });
      expect(ofOld.body).toMatchObject({ items: [] });
    });

    it('answers 403 FORBIDDEN to the scorer and to a manager, and 404 through another league’s route', async () => {
      await returnReport(board.token).expect(200);
      const newScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);
      const manager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);
      const bothBoards = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.BOARD },
        { organizationId: organizationB, role: LEAGUE_ROLES.BOARD },
      ]);
      const body = { revision: GAME_REVISION_RETURNED, scorerId: newScorer.id };

      const ofScorer = await reassign(scorer.token, body).expect(403);
      const ofManager = await reassign(manager.token, body).expect(403);
      const ofOtherLeague = await reassign(
        bothBoards.token,
        body,
        `${gamesOf({ ...fixture, organizationId: organizationB })}/${gameId}`,
      ).expect(404);

      expectErrorBody(ofScorer.body, 'FORBIDDEN');
      expectErrorBody(ofManager.body, 'FORBIDDEN');
      expect(ofOtherLeague.body).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(await storedGame()).toMatchObject({ status: 'returned', revision: GAME_REVISION_RETURNED });
    });
  });

  describe('POST …/report/approval, in one transaction', () => {
    it('leaves the game, the version and the appearances as they were when the game update fails after the insert', async () => {
      jest
        .spyOn(app.get(GamesService), 'markResultPublished')
        .mockRejectedValueOnce(new Error('Fake failure after the appearances insert'));

      await approve(board.token).expect(500);

      expect(await storedGame()).toMatchObject({ status: 'submitted', revision: 2 });
      expect(await storedGame()).not.toHaveProperty('result');
      expect(await reportModel.countDocuments({ status: 'submitted', revision: 2 })).toBe(1);
      expect(await appearanceModel.countDocuments()).toBe(0);
    });

    it('rolls everything back when the audit entry, the last write, fails', async () => {
      const before = await auditLog.countDocuments();
      jest
        .spyOn(app.get(AuditLogService), 'record')
        .mockRejectedValueOnce(new Error('Fake failure of the audit write'));

      await approve(board.token).expect(500);

      expect(await storedGame()).toMatchObject({ status: 'submitted', revision: 2 });
      expect(await reportModel.countDocuments({ status: 'approved' })).toBe(0);
      expect(await appearanceModel.countDocuments()).toBe(0);
      expect(await auditLog.countDocuments()).toBe(before);
    });
  });

  describe('review, the gaps of the acceptance list', () => {
    it('answers 403 FORBIDDEN to a manager and to the board of another league on an approval', async () => {
      const manager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);
      const otherBoard = await account([{ organizationId: organizationB, role: LEAGUE_ROLES.BOARD }]);

      const ofManager = await approve(manager.token).expect(403);
      const ofOtherBoard = await approve(otherBoard.token).expect(403);

      expectErrorBody(ofManager.body, 'FORBIDDEN');
      expectErrorBody(ofOtherBoard.body, 'FORBIDDEN');
      expect(await storedGame()).toMatchObject({ status: 'submitted', revision: 2 });
    });

    it('answers 404 to an approval through another league’s route, publishing nothing', async () => {
      const bothBoards = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.BOARD },
        { organizationId: organizationB, role: LEAGUE_ROLES.BOARD },
      ]);

      const response = await approve(
        bothBoards.token,
        undefined,
        reportOf(gameId, { ...fixture, organizationId: organizationB }),
      ).expect(404);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(await appearanceModel.countDocuments()).toBe(0);
    });

    it('answers 409 GAME_STATUS_TRANSITION_INVALID to the approval of a scheduled game and of a published one', async () => {
      const scheduled = await schedule('2027-03-06', scorer.id);
      await approve(board.token).expect(200);

      const ofScheduled = await approve(board.token, { gameRevision: 1, reportRevision: 1 }, reportOf(scheduled));
      const again = await approve(board.token, { gameRevision: 3, reportRevision: 3 });

      expect(ofScheduled.status).toBe(409);
      expect(ofScheduled.body).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID' });
      expect(again.status).toBe(409);
      expect(again.body).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID' });
      expect(await appearanceModel.countDocuments()).toBe(2);
    });

    it('answers 409 TOURNAMENT_CLOSED to a return in a finished tournament, writing nothing', async () => {
      await setTournamentStatus('active');
      await setTournamentStatus('finished');

      const response = await returnReport(board.token).expect(409);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_CLOSED' });
      expect(await storedGame()).toMatchObject({ status: 'submitted', revision: 2 });
      expect(await reportModel.countDocuments({ status: 'submitted', revision: 2 })).toBe(1);
    });

    it('lets only one of two approvals at once publish: one version approved, one audit entry', async () => {
      const responses = await Promise.all([approve(board.token), approve(board.token)]);

      const refused = responses.find(({ status }) => status === 409);
      expect(['GAME_REVISION_CONFLICT', 'GAME_REPORT_REVISION_CONFLICT', 'GAME_STATUS_TRANSITION_INVALID']).toContain(
        (refused?.body as { code?: string } | undefined)?.code,
      );
      expect(await reportModel.countDocuments({ status: 'approved' })).toBe(1);
      expect(await auditLog.countDocuments({ action: 'game.published', entityId: gameId })).toBe(1);
      expect(
        await appearanceModel.countDocuments({
          gameId: new Types.ObjectId(gameId),
          rosterEntryId: new Types.ObjectId(fixture.home[0]),
        }),
      ).toBe(1);
    });

    it('answers 409 to a schedule edit of a published game, with the old revision and with the new one', async () => {
      await approve(board.token).expect(200);
      const path = `${gamesOf()}/${gameId}`;
      const edit = { startDate: '2027-03-07', startTime: '12:00', reason: 'Fake reason' };

      const stale = await send('patch', path, board.token).send({ revision: 2, ...edit });
      const current = await send('patch', path, board.token).send({ revision: 3, ...edit });

      expect(stale.status).toBe(409);
      expect(['GAME_REVISION_CONFLICT', 'GAME_RESULT_LOCKED']).toContain((stale.body as { code: string }).code);
      expect(current.status).toBe(409);
      expect(current.body).toMatchObject({ code: 'GAME_RESULT_LOCKED' });
      expect(await storedGame()).toMatchObject({ status: 'published', revision: 3 });
    });

    it.each(['published', 'cancelled'])(
      'never publishes through the status endpoint: %s on a submitted game is refused',
      async (status) => {
        const response = await send('patch', `${gamesOf()}/${gameId}/status`, board.token).send({
          revision: 2,
          status,
          reason: 'Fake reason',
        });

        expect([400, 409]).toContain(response.status);
        expect(await storedGame()).toMatchObject({ status: 'submitted', revision: 2 });
        expect(await storedGame()).not.toHaveProperty('result');
      },
    );

    it('takes the published game out of the scorer’s default list and lists it when asked', async () => {
      await approve(board.token).expect(200);

      const mine = await send('get', under(organizationA, 'my-games'), scorer.token).expect(200);
      const published = await send('get', `${under(organizationA, 'my-games')}?status=published`, scorer.token).expect(
        200,
      );

      expect((mine.body as { items: { id: string }[] }).items.map(({ id }) => id)).not.toContain(gameId);
      expect(published.body).toMatchObject({ items: [{ id: gameId, status: 'published' }] });
    });

    it('never shows the board’s comment of a returned game to a manager or to a scorer not assigned', async () => {
      await returnReport(board.token).expect(200);
      const manager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);
      const otherScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);

      const responses = await Promise.all([
        send('get', reportOf(), manager.token),
        send('get', reportOf(), otherScorer.token),
        send('get', gamesOf(), manager.token),
        send('get', `${gamesOf()}/${gameId}`, manager.token),
      ]);

      expect(responses.map(({ status }) => status)).toEqual([403, 403, 200, 200]);
      for (const response of responses) expect(JSON.stringify(response.body)).not.toContain('Fake comment');
    });

    it('takes the participants away from a manager whose membership was removed', async () => {
      await approve(board.token).expect(200);
      const user: UserRecord = await users.create(buildUserInput());
      const membership = await organizations.addMembership(
        organizationA,
        { userId: user.id, role: LEAGUE_ROLES.MANAGER, scope: { type: 'team', id: fixture.awayTeamId } },
        SYSTEM_CONTEXT,
      );
      const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
      const path = `${gamesOf()}/${gameId}/participants`;
      await send('get', path, token).expect(200);

      await organizations.removeMembership(organizationA, membership.id, SYSTEM_CONTEXT);
      const response = await send('get', path, token);

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
    });

    it('answers 403 FORBIDDEN to a plain member asking for the participants, and 403 to another league', async () => {
      await approve(board.token).expect(200);
      const unscopedManager = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.MANAGER }]);
      const outsider = await account([{ organizationId: organizationB, role: LEAGUE_ROLES.BOARD }]);
      const path = `${gamesOf()}/${gameId}/participants`;

      const ofUnscoped = await send('get', path, unscopedManager.token);
      const ofOutsider = await send('get', path, outsider.token);

      expect(ofUnscoped.status).toBe(403);
      expect(ofOutsider.status).toBe(403);
      expectErrorBody(ofOutsider.body, 'FORBIDDEN');
    });

    it('sends the participants without the stored player ids, accounts or identity data', async () => {
      await approve(board.token).expect(200);
      const homeManager = await account([
        { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: fixture.homeTeamId },
      ]);

      const response = await send('get', `${gamesOf()}/${gameId}/participants`, homeManager.token).expect(200);

      const body = response.body as { participants: Record<string, unknown>[] };
      for (const participant of body.participants) {
        expect(Object.keys(participant).sort()).toEqual(
          expect.arrayContaining(['number', 'player', 'rosterEntryId', 'teamEntryId']),
        );
        expect(participant).not.toHaveProperty('playerId');
        expect(participant).not.toHaveProperty('leagueId');
      }
      const text = JSON.stringify(response.body);
      expect(text).not.toMatch(/curp|email|approvedBy|submittedBy|reviewComment/i);
    });
  });

  describe('a player transferred between the two teams of the game', () => {
    /**
     * Allowed transfers: the first home player is released on the game day (still on the roster that day)
     * and the second away entry becomes the same player. Written straight to MongoDB, as the transfer flow
     * would leave it.
     */
    async function transferHomePlayerAway(): Promise<void> {
      const home = await rosterModel.collection.findOne({ _id: new Types.ObjectId(fixture.home[0]) });
      if (home === null) throw new Error('expected the home entry');
      await rosterModel.collection.updateOne(
        { _id: home._id },
        { $set: { status: 'released', active: false, to: GAME_DATE } },
      );
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.away[1]) },
        { $set: { playerId: home.playerId } },
      );
    }

    /** The transferred player on both sides: the first home entry and the second away entry. */
    function bothSidesBody(): object {
      return draftBody({
        participants: [
          { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[0] },
          { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[1] },
        ],
      });
    }

    function expectRepeatedPlayer(body: unknown): void {
      expect(body).toMatchObject({
        code: 'GAME_PARTICIPANTS_INVALID',
        details: { rosterEntryIds: [fixture.home[0], fixture.away[1]] },
      });
    }

    it('refuses the same player on both sides before the approval, not as a revision conflict', async () => {
      await transferHomePlayerAway();
      const twice = await schedule('2027-03-06', scorer.id);

      const saved = await send('put', reportOf(twice), scorer.token).send(bothSidesBody());

      expect(saved.status).toBe(400);
      expectRepeatedPlayer(saved.body);
      expect(await reportModel.countDocuments({ gameId: new Types.ObjectId(twice) })).toBe(0);
    });

    it('refuses the submission of a draft saved before the transfer, leaving the game to capture', async () => {
      const twice = await schedule('2027-03-06', scorer.id);
      await send('put', reportOf(twice), scorer.token).send(bothSidesBody()).expect(200);
      await transferHomePlayerAway();

      const submitted = await send('post', `${reportOf(twice)}/submission`, scorer.token).send({
        gameRevision: 1,
        reportRevision: 1,
      });

      expect(submitted.status).toBe(400);
      expectRepeatedPlayer(submitted.body);
      expect(await storedGame(twice)).toMatchObject({ status: 'scheduled', revision: 1 });
      expect(await reportModel.countDocuments({ gameId: new Types.ObjectId(twice), status: 'draft' })).toBe(1);
    });

    it('refuses the approval of a version submitted before the transfer, writing nothing', async () => {
      const twice = await schedule('2027-03-06', scorer.id);
      await send('put', reportOf(twice), scorer.token).send(bothSidesBody()).expect(200);
      await send('post', `${reportOf(twice)}/submission`, scorer.token)
        .send({ gameRevision: 1, reportRevision: 1 })
        .expect(200);
      await transferHomePlayerAway();

      const approved = await approve(board.token, { gameRevision: 2, reportRevision: 2 }, reportOf(twice));

      expect(approved.status).toBe(400);
      expectRepeatedPlayer(approved.body);
      expect(await storedGame(twice)).toMatchObject({ status: 'submitted', revision: 2 });
      expect(await storedGame(twice)).not.toHaveProperty('result');
      expect(await reportModel.countDocuments({ gameId: new Types.ObjectId(twice), status: 'submitted' })).toBe(1);
      expect(await appearanceModel.countDocuments({ gameId: new Types.ObjectId(twice) })).toBe(0);
      expect(await auditLog.countDocuments({ action: 'game.published', entityId: twice })).toBe(0);
    });
  });
});
