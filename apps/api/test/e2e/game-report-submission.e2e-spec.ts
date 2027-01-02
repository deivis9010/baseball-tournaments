import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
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
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  readonly venueId: string;
  /** Roster entries: two of the home team, two of the away team. */
  readonly home: readonly [string, string];
  readonly away: readonly [string, string];
}

describe('Game report submission (e2e)', () => {
  let app: NestExpressApplication;
  let clock: FakeClock;
  let gameModel: Model<Game>;
  let reportModel: Model<GameReport>;
  let rosterModel: Model<RosterEntry>;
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

  function gamesOf(of: Fixture = fixture): string {
    return `${under(of.organizationId, 'tournaments')}/${of.tournamentId}/games`;
  }

  function reportOf(id: string = gameId, of: Fixture = fixture): string {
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
    const register = async (): Promise<string> => {
      const teamId = await createIn(organizationId, board.token, 'teams', buildTeamInput());
      return createIn(organizationId, board.token, `tournaments/${tournamentId}/team-entries`, { teamId });
    };
    const homeEntryId = await register();
    const awayEntryId = await register();
    const of = { organizationId, tournamentId };
    return {
      organizationId,
      tournamentId,
      homeEntryId,
      awayEntryId,
      venueId: await createIn(organizationId, board.token, 'venues', buildVenueInput()),
      home: [await propose(of, homeEntryId, 1), await propose(of, homeEntryId, 2)],
      away: [await propose(of, awayEntryId, 1), await propose(of, awayEntryId, 2)],
    };
  }

  async function schedule(startDate: string, scorerId: string | undefined, of: Fixture = fixture): Promise<string> {
    const response = await send('post', gamesOf(of), board.token)
      .send({
        homeEntryId: of.homeEntryId,
        awayEntryId: of.awayEntryId,
        startDate,
        startTime: '10:00',
        venueId: of.venueId,
        ...(scorerId === undefined ? {} : { scorerId }),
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

  function save(token: string | null, body: object = draftBody(), path = reportOf()): request.Test {
    return send('put', path, token).send(body);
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
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // The unique indexes back the 409 checks; transactions need the collections to exist.
    await Promise.all(
      [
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
    await Promise.all([gameModel.deleteMany({}), reportModel.deleteMany({})]);
    // A scorer of both leagues: league B's route must never reach a game of league A.
    scorer = await account([
      { organizationId: organizationA, role: LEAGUE_ROLES.SCORER },
      { organizationId: organizationB, role: LEAGUE_ROLES.SCORER },
    ]);
    fixture = await createFixture();
    gameId = await schedule(GAME_DATE, scorer.id);
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  function submissionOf(id: string = gameId, of: Fixture = fixture): string {
    return `${reportOf(id, of)}/submission`;
  }

  function submit(token: string | null, body: object = { gameRevision: 1, reportRevision: 1 }, path = submissionOf()) {
    return send('post', path, token).send(body);
  }

  /** The game as stored, read straight from MongoDB. */
  async function storedGame(id: string = gameId) {
    const stored = await gameModel.collection.findOne({ _id: new Types.ObjectId(id) });
    if (stored === null) throw new Error('expected the game');
    return stored;
  }

  beforeEach(async () => {
    await save(scorer.token).expect(200);
  });

  describe('POST …/report/submission', () => {
    it('submits the draft as version 1 and the game as submitted at its next revision', async () => {
      const response = await submit(scorer.token).expect(200);

      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({
        report: {
          gameId,
          status: 'submitted',
          version: 1,
          revision: 2,
          submittedAt: TODAY.toISOString(),
          result: { homeRuns: 5, awayRuns: 3, winnerEntryId: fixture.homeEntryId },
        },
        game: { status: 'submitted', revision: 2 },
      });
      const body = response.body as { report: Record<string, unknown> };
      expect(body.report).not.toHaveProperty('submittedBy');
      const game = await storedGame();
      expect(game).toMatchObject({ status: 'submitted', revision: 2 });
      expect(game.changeHistory).toEqual([
        {
          at: TODAY,
          actorId: new Types.ObjectId(scorer.id),
          field: 'status',
          from: 'scheduled',
          to: 'submitted',
          reason: 'resultSubmitted',
        },
      ]);
    });

    it('leaves no draft: the report is the submitted version, and saving again is refused', async () => {
      await submit(scorer.token).expect(200);

      const report = await send('get', reportOf(), scorer.token).expect(200);
      const again = await save(scorer.token).expect(409);

      expect(report.body).toMatchObject({ status: 'submitted', version: 1 });
      expect(await reportModel.countDocuments({ status: 'draft' })).toBe(0);
      expect(again.body).toMatchObject({ code: 'GAME_NOT_CAPTURABLE' });
    });

    it('records gameReport.submitted with the field names only', async () => {
      const auditLog = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));

      const response = await submit(scorer.token).expect(200);

      const body = response.body as { report: { id: string } };
      const entry = await auditLog.findOne({ action: 'gameReport.submitted', entityId: body.report.id }).lean().exec();
      // As JSON, so the stored ObjectIds compare as their ids.
      expect(JSON.parse(JSON.stringify(entry))).toMatchObject({
        actorType: 'user',
        actorId: scorer.id,
        organizationId: organizationA,
        entityType: 'gameReport',
        entityId: body.report.id,
        changedFields: ['status', 'version', 'submittedBy', 'submittedAt'],
      });
      expect(JSON.stringify(entry)).not.toContain('Fake Player');
    });

    it('shows the game under "submitted" in my games', async () => {
      await submit(scorer.token).expect(200);

      const mine = await send('get', under(organizationA, 'my-games'), scorer.token).expect(200);

      expect(mine.body).toMatchObject({ items: [{ id: gameId, status: 'submitted', revision: 2 }] });
    });

    it('numbers a submission after a return as the next version, from a new draft', async () => {
      await submit(scorer.token).expect(200);
      await reportModel.collection.updateOne({ status: 'submitted' }, { $set: { status: 'returned' } });
      await gameModel.collection.updateOne(
        { _id: new Types.ObjectId(gameId) },
        { $set: { status: 'returned' }, $inc: { revision: 1 } },
      );

      await save(scorer.token).expect(200);
      const second = await submit(scorer.token, { gameRevision: 3, reportRevision: 1 }).expect(200);

      expect(second.body).toMatchObject({ report: { version: 2 }, game: { status: 'submitted', revision: 4 } });
      expect(await reportModel.countDocuments()).toBe(2);
    });

    it('answers 409 GAME_NOT_CAPTURABLE to a second submission', async () => {
      await submit(scorer.token).expect(200);

      const response = await submit(scorer.token, { gameRevision: 2, reportRevision: 2 }).expect(409);

      expect(response.body).toMatchObject({ code: 'GAME_NOT_CAPTURABLE' });
    });

    it('answers 409 GAME_REVISION_CONFLICT to a stale game revision, before the status', async () => {
      await submit(scorer.token).expect(200);

      const response = await submit(scorer.token).expect(409);

      expect(response.body).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT to a stale draft revision', async () => {
      await save(scorer.token, draftBody({ revision: 1 })).expect(200);

      const response = await submit(scorer.token, { gameRevision: 1, reportRevision: 1 }).expect(409);

      expect(response.body).toMatchObject({ code: 'GAME_REPORT_REVISION_CONFLICT' });
      expect((await storedGame()).status).toBe('scheduled');
    });

    it('answers 404 GAME_REPORT_NOT_FOUND to a game without a draft', async () => {
      const other = await schedule('2027-03-06', scorer.id, fixture);

      const response = await submit(scorer.token, undefined, submissionOf(other)).expect(404);

      expect(response.body).toMatchObject({ code: 'GAME_REPORT_NOT_FOUND' });
    });

    it('answers 409 GAME_PARTICIPANT_INVALID when a player was released before the game since the draft', async () => {
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.home[0]) },
        { $set: { status: 'released', active: false, to: '2027-03-06' } },
      );

      const response = await submit(scorer.token).expect(409);

      expect(response.body).toMatchObject({
        code: 'GAME_PARTICIPANT_INVALID',
        details: { rosterEntryId: fixture.home[0] },
      });
      expect(await reportModel.countDocuments({ status: 'draft' })).toBe(1);
    });

    it('answers 409 GAME_NOT_STARTED before the league date of the game', async () => {
      clock.set(new Date('2027-03-07T05:00:00.000Z'));
      const later = await schedule('2027-03-08', scorer.id, fixture);
      await save(scorer.token, draftBody(), reportOf(later)).expect(409);
      await reportModel.collection.insertOne({
        leagueId: new Types.ObjectId(organizationA),
        tournamentId: new Types.ObjectId(fixture.tournamentId),
        gameId: new Types.ObjectId(later),
        source: 'manual',
        level: 'quick',
        status: 'draft',
        result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
        participants: [],
        revision: 1,
        createdAt: TODAY,
        updatedAt: TODAY,
      });

      const response = await submit(scorer.token, undefined, submissionOf(later)).expect(409);

      expect(response.body).toMatchObject({ code: 'GAME_NOT_STARTED' });
    });

    it('answers 409 TOURNAMENT_CLOSED in a finished tournament', async () => {
      await setTournamentStatus('active');
      await setTournamentStatus('finished');

      const response = await submit(scorer.token).expect(409);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_CLOSED' });
    });

    it('keeps the submitted game from a schedule edit made with the old revision', async () => {
      await submit(scorer.token).expect(200);

      const stale = await send('patch', `${gamesOf()}/${gameId}`, board.token)
        .send({ revision: 1, startDate: GAME_DATE, startTime: '12:00', reason: 'Fake: lluvia' })
        .expect(409);
      const current = await send('patch', `${gamesOf()}/${gameId}`, board.token)
        .send({ revision: 2, startDate: GAME_DATE, startTime: '12:00', reason: 'Fake: lluvia' })
        .expect(409);

      expect(stale.body).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
      expect(current.body).toMatchObject({ code: 'GAME_RESULT_LOCKED' });
      expect(await storedGame()).toMatchObject({ status: 'submitted', revision: 2 });
    });

    it('answers 403 FORBIDDEN to a scorer of the league who is not the game’s', async () => {
      const other = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);

      const response = await submit(other.token).expect(403);

      expectErrorBody(response.body, 'FORBIDDEN');
    });

    it('answers 403 FORBIDDEN to the board, which has no scorer role', async () => {
      const response = await submit(board.token).expect(403);

      expectErrorBody(response.body, 'FORBIDDEN');
    });

    it('answers 404 through another league’s route to a game of this one', async () => {
      const response = await submit(
        scorer.token,
        undefined,
        submissionOf(gameId, { ...fixture, organizationId: organizationB }),
      ).expect(404);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
    });

    it('answers 401 without a session', async () => {
      const response = await submit(null).expect(401);

      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it.each([
      ['without revisions', {}],
      ['with a text revision', { gameRevision: '1', reportRevision: 1 }],
      ['with revision 0', { gameRevision: 0, reportRevision: 1 }],
      ['with an unknown field', { gameRevision: 1, reportRevision: 1, status: 'published' }],
    ])('answers 400 VALIDATION_FAILED %s', async (_case, body) => {
      const response = await submit(scorer.token, body).expect(400);

      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });
  });

  describe('POST …/report/submission (verification extras)', () => {
    it('refuses a status change of the submitted game made with the old revision, and with the new one', async () => {
      await submit(scorer.token).expect(200);

      const stale = await send('patch', `${gamesOf()}/${gameId}/status`, board.token)
        .send({ revision: 1, status: 'postponed', reason: 'Fake: lluvia' })
        .expect(409);
      const current = await send('patch', `${gamesOf()}/${gameId}/status`, board.token)
        .send({ revision: 2, status: 'postponed', reason: 'Fake: lluvia' })
        .expect(409);

      expect(stale.body).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
      expect(current.body).toHaveProperty('code');
      expect(await storedGame()).toMatchObject({ status: 'submitted', revision: 2 });
    });

    it('refuses a scorer change of the submitted game made with the old revision, keeping the scorer', async () => {
      await submit(scorer.token).expect(200);
      const next = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);

      const stale = await send('patch', `${gamesOf()}/${gameId}`, board.token)
        .send({ revision: 1, scorerId: next.id })
        .expect(409);
      const current = await send('patch', `${gamesOf()}/${gameId}`, board.token)
        .send({ revision: 2, scorerId: next.id })
        .expect(409);

      expect(stale.body).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
      expect(current.body).toMatchObject({ code: 'GAME_RESULT_LOCKED' });
      expect(String((await storedGame()).scorerId)).toBe(scorer.id);
    });

    it('keeps the scorer and the umpires of the game when it is submitted', async () => {
      const before = await storedGame();

      await submit(scorer.token).expect(200);

      const after = await storedGame();
      expect(String(after.scorerId)).toBe(scorer.id);
      expect(after.umpires).toEqual(before.umpires);
      expect(after.startsAt).toEqual(before.startsAt);
    });

    it('accepts one of two submissions sent at once and stores one version', async () => {
      const responses = await Promise.all([submit(scorer.token), submit(scorer.token)]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      const refused = responses.find(({ status }) => status === 409);
      expect(refused?.body).toHaveProperty('code');
      expect(await reportModel.countDocuments({ status: 'submitted' })).toBe(1);
      expect(await reportModel.countDocuments({ status: 'draft' })).toBe(0);
      expect(await storedGame()).toMatchObject({ status: 'submitted', revision: 2 });
    });

    it('answers 409 GAME_TIEBREAK_NOT_ALLOWED when the tournament stopped allowing the coin toss since the draft', async () => {
      const tie = {
        result: {
          homeRuns: 2,
          awayRuns: 2,
          inningsPlayed: 9,
          type: 'regular',
          tiebreak: { method: 'coinToss', winnerEntryId: fixture.awayEntryId },
        },
      };
      await save(scorer.token, draftBody({ revision: 1, ...tie })).expect(200);
      await send('patch', `${under(organizationA, 'tournaments')}/${fixture.tournamentId}/settings`, board.token)
        .send({ changes: { gameTiebreak: { method: 'extraInnings' } }, reason: 'Fake reason: league rule' })
        .expect(200);

      const response = await submit(scorer.token, { gameRevision: 1, reportRevision: 2 }).expect(409);

      expect(response.body).toMatchObject({ code: 'GAME_TIEBREAK_NOT_ALLOWED' });
      expect(await reportModel.countDocuments({ status: 'draft' })).toBe(1);
    });

    it('stores the coin-toss winner as the winner of a tied result', async () => {
      const tie = {
        result: {
          homeRuns: 2,
          awayRuns: 2,
          inningsPlayed: 9,
          type: 'regular',
          tiebreak: { method: 'coinToss', winnerEntryId: fixture.awayEntryId },
        },
      };
      await save(scorer.token, draftBody({ revision: 1, ...tie })).expect(200);

      const response = await submit(scorer.token, { gameRevision: 1, reportRevision: 2 }).expect(200);

      expect(response.body).toMatchObject({ report: { result: { winnerEntryId: fixture.awayEntryId } } });
    });

    it('answers 403 FORBIDDEN to the assigned scorer whose role was removed', async () => {
      const memberships = await organizations.findMembershipsOfUser(scorer.id);
      const scorerRole = memberships.find(
        ({ role, organizationId }) => role === LEAGUE_ROLES.SCORER && organizationId === organizationA,
      );
      if (scorerRole === undefined) throw new Error('expected the scorer role');
      await organizations.removeMembership(organizationA, scorerRole.id, SYSTEM_CONTEXT);

      const response = await submit(scorer.token);

      expect(response.status).toBe(403);
      expect(await storedGame()).toMatchObject({ status: 'scheduled', revision: 1 });
    });

    it('answers 409 TOURNAMENT_CLOSED in a cancelled tournament', async () => {
      await setTournamentStatus('cancelled');

      const response = await submit(scorer.token).expect(409);

      expect(response.body).toMatchObject({ code: 'TOURNAMENT_CLOSED' });
    });

    it('never returns who submitted, to the scorer or to the board', async () => {
      await submit(scorer.token).expect(200);

      const ofScorer = await send('get', reportOf(), scorer.token).expect(200);
      const ofBoard = await send('get', reportOf(), board.token).expect(200);

      expect(ofScorer.headers['cache-control']).toBe('no-store');
      expect(ofScorer.body).not.toHaveProperty('submittedBy');
      expect(ofBoard.body).not.toHaveProperty('submittedBy');
      expect(JSON.stringify(ofBoard.body)).not.toContain(scorer.id);
    });
  });

  describe('POST …/report/submission, in one transaction', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('rolls back the version and the game when the audit entry fails, after every write', async () => {
      const auditLog = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
      const before = await auditLog.countDocuments();
      jest
        .spyOn(app.get(AuditLogService), 'record')
        .mockRejectedValueOnce(new Error('Fake failure of the audit write'));

      await submit(scorer.token).expect(500);

      expect(await storedGame()).toMatchObject({ status: 'scheduled', revision: 1, changeHistory: [] });
      const reports = await reportModel.find().lean().exec();
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({ status: 'draft', revision: 1 });
      expect(reports[0]).not.toHaveProperty('version');
      expect(await auditLog.countDocuments()).toBe(before);
    });

    it('leaves the game, the draft and the audit log as they were when the game update fails', async () => {
      const auditLog = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
      const before = await auditLog.countDocuments();
      const spy = jest
        .spyOn(app.get(GamesService), 'markResultSubmitted')
        .mockRejectedValueOnce(new Error('Fake failure after the report update'));

      await submit(scorer.token).expect(500);

      expect(spy).toHaveBeenCalledTimes(1);
      expect(await storedGame()).toMatchObject({ status: 'scheduled', revision: 1 });
      const reports = await reportModel.find().lean().exec();
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({ status: 'draft', revision: 1 });
      expect(reports[0]).not.toHaveProperty('version');
      expect(reports[0]).not.toHaveProperty('submittedAt');
      expect(await auditLog.countDocuments()).toBe(before);
    });
  });
});
