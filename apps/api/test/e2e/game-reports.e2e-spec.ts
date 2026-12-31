import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
import { Clock } from '../../src/common/time/clock';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { UserRecord } from '../../src/core/users/users.types';
import { Category } from '../../src/modules/categories/schemas/category.schema';
import { GameReport } from '../../src/modules/game-reports/schemas/game-report.schema';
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

describe('Game reports (e2e)', () => {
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
  let boardOfB: Account;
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

  async function setGameStatus(id: string, status: string): Promise<void> {
    await gameModel.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { status } });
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
    boardOfB = await account([{ organizationId: organizationB, role: LEAGUE_ROLES.BOARD }]);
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

  describe('PUT …/report (save the draft)', () => {
    it('lets the assigned scorer create the draft, then update it from its revision', async () => {
      const created = await save(scorer.token).expect(200);
      const updated = await save(
        scorer.token,
        draftBody({ revision: 1, result: { homeRuns: 6, awayRuns: 3, inningsPlayed: 9, type: 'regular' } }),
      ).expect(200);

      expect(created.headers['cache-control']).toBe('no-store');
      expect(created.body).toMatchObject({ gameId, status: 'draft', revision: 1 });
      expect(created.body).not.toHaveProperty('version');
      expect(updated.body).toMatchObject({ revision: 2, result: { homeRuns: 6, inningsPlayed: 9 } });
      expect(await reportModel.countDocuments()).toBe(1);
    });

    it('takes the number and the player from the roster entry, and returns no stored fields', async () => {
      const response = await save(scorer.token).expect(200);

      const body = response.body as Record<string, unknown>;
      expect(Object.keys(body).sort()).toEqual(
        ['gameId', 'id', 'participants', 'result', 'revision', 'status', 'updatedAt'].sort(),
      );
      expect(body.participants).toEqual([
        {
          teamEntryId: fixture.homeEntryId,
          rosterEntryId: fixture.home[0],
          number: 1,
          sheetNumber: '23/7',
          player: { id: expect.any(String), firstName: 'Fake', lastName: 'Player 1' },
        },
        {
          teamEntryId: fixture.awayEntryId,
          rosterEntryId: fixture.away[0],
          number: 1,
          player: { id: expect.any(String), firstName: 'Fake', lastName: 'Player 1' },
        },
      ]);
    });

    it('lets the scorer capture a returned game', async () => {
      await setGameStatus(gameId, 'returned');

      await save(scorer.token).expect(200);
    });

    it('accepts a tie decided by a coin toss in a tournament that allows it', async () => {
      const body = draftBody({
        result: {
          homeRuns: 4,
          awayRuns: 4,
          inningsPlayed: 9,
          type: 'regular',
          tiebreak: { method: 'coinToss', winnerEntryId: fixture.awayEntryId },
        },
      });

      const response = await save(scorer.token, body).expect(200);

      expect(response.body).toMatchObject({
        result: { tiebreak: { method: 'coinToss', winnerEntryId: fixture.awayEntryId } },
      });
    });

    it('accepts a player released after the game day', async () => {
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.home[1]) },
        { $set: { status: 'released', active: false, to: '2027-03-08' } },
      );
      const body = draftBody({
        participants: [
          { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[1] },
          { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[0] },
        ],
      });

      await save(scorer.token, body).expect(200);
    });

    it('lets a scorer assigned later inherit the draft, and refuses the previous one', async () => {
      await save(scorer.token).expect(200);
      const next = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);
      await send('patch', `${gamesOf()}/${gameId}`, board.token).send({ revision: 1, scorerId: next.id }).expect(200);

      const read = await send('get', reportOf(), next.token).expect(200);
      const continued = await save(next.token, draftBody({ revision: 1 })).expect(200);
      const previous = await save(scorer.token, draftBody({ revision: 2 }));

      expect(read.body).toMatchObject({ status: 'draft', revision: 1 });
      expect(continued.body).toMatchObject({ revision: 2 });
      expect(previous.status).toBe(403);
      expect(await reportModel.countDocuments()).toBe(1);
    });

    it('writes no audit entry for a draft', async () => {
      const auditLog = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
      const before = await auditLog.countDocuments();

      await save(scorer.token).expect(200);

      expect(await auditLog.countDocuments()).toBe(before);
    });

    describe('access', () => {
      it('answers 401 UNAUTHENTICATED without a token', async () => {
        const response = await save(null);

        expect(response.status).toBe(401);
        expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
      });

      it('answers 403 FORBIDDEN to another scorer of the league', async () => {
        const other = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);

        const response = await save(other.token);

        expect(response.status).toBe(403);
        expectErrorBody(response.body as unknown, 'FORBIDDEN');
      });

      it('answers 403 FORBIDDEN to the board without the scorer role', async () => {
        const response = await save(board.token);

        expect(response.status).toBe(403);
        expectErrorBody(response.body as unknown, 'FORBIDDEN');
      });

      it('answers 403 FORBIDDEN to the assigned scorer whose role was removed while still a manager', async () => {
        const teamId = await createIn(organizationA, board.token, 'teams', buildTeamInput());
        const both = await account([
          { organizationId: organizationA, role: LEAGUE_ROLES.SCORER },
          { organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId },
        ]);
        const id = await schedule('2027-03-08', both.id);
        const memberships = await organizations.findMembershipsOfUser(both.id);
        const scorerRole = memberships.find(({ role }) => role === LEAGUE_ROLES.SCORER);
        if (scorerRole === undefined) throw new Error('expected the scorer role');
        await organizations.removeMembership(organizationA, scorerRole.id, SYSTEM_CONTEXT);

        const response = await save(both.token, draftBody(), reportOf(id));

        expect(response.status).toBe(403);
        expectErrorBody(response.body as unknown, 'FORBIDDEN');
      });

      it('answers 403 FORBIDDEN in a league the account does not belong to', async () => {
        const response = await save(boardOfB.token);

        expect(response.status).toBe(403);
        expectErrorBody(response.body as unknown, 'FORBIDDEN');
      });

      it('answers 404 TOURNAMENT_NOT_FOUND to a game of another league reached through the own league', async () => {
        const path = `${under(organizationB, 'tournaments')}/${fixture.tournamentId}/games/${gameId}/report`;

        const response = await save(scorer.token, draftBody(), path);

        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
      });

      it('answers 404 GAME_NOT_FOUND to an unknown game', async () => {
        const response = await save(scorer.token, draftBody(), reportOf(new Types.ObjectId().toHexString()));

        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: 'GAME_NOT_FOUND' });
      });
    });

    describe('game and tournament', () => {
      it.each(['postponed', 'cancelled', 'submitted', 'published'])(
        'answers 409 GAME_NOT_CAPTURABLE to a %s game',
        async (status) => {
          await setGameStatus(gameId, status);

          const response = await save(scorer.token);

          expect(response.status).toBe(409);
          expect(response.body).toMatchObject({ code: 'GAME_NOT_CAPTURABLE' });
        },
      );

      it('answers 409 GAME_NOT_STARTED before the league date of the game', async () => {
        const later = await schedule('2027-03-14', scorer.id);

        const response = await save(scorer.token, draftBody(), reportOf(later));

        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({ code: 'GAME_NOT_STARTED' });
      });

      it('answers 409 TOURNAMENT_CLOSED in a finished tournament', async () => {
        await setTournamentStatus('active');
        await setTournamentStatus('finished');

        const response = await save(scorer.token);

        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({ code: 'TOURNAMENT_CLOSED' });
      });

      it('answers 409 GAME_REPORT_REVISION_CONFLICT to a stale revision, changing nothing', async () => {
        await save(scorer.token).expect(200);
        await save(scorer.token, draftBody({ revision: 1 })).expect(200);

        const stale = await save(scorer.token, draftBody({ revision: 1 }));
        const firstAgain = await save(scorer.token);

        expect(stale.status).toBe(409);
        expect(stale.body).toMatchObject({ code: 'GAME_REPORT_REVISION_CONFLICT' });
        expect(firstAgain.status).toBe(409);
        expect((await reportModel.findOne().lean().exec())?.revision).toBe(2);
      });
    });

    describe('rules', () => {
      it('answers 409 GAME_PARTICIPANT_INVALID with the entry for a player of the other team', async () => {
        const body = draftBody({
          participants: [
            { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[0] },
            { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.home[1] },
          ],
        });

        const response = await save(scorer.token, body);

        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({
          code: 'GAME_PARTICIPANT_INVALID',
          details: { rosterEntryId: fixture.home[1] },
        });
      });

      it('answers 409 GAME_PARTICIPANT_INVALID for a player released before the game', async () => {
        await rosterModel.collection.updateOne(
          { _id: new Types.ObjectId(fixture.away[0]) },
          { $set: { status: 'released', active: false, to: '2027-03-06' } },
        );

        const response = await save(scorer.token);

        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({ details: { rosterEntryId: fixture.away[0] } });
      });

      it('answers 400 GAME_PARTICIPANTS_INVALID to a repeated participant', async () => {
        const body = draftBody({
          participants: [
            { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[0] },
            { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[0] },
            { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[0] },
          ],
        });

        const response = await save(scorer.token, body);

        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({ code: 'GAME_PARTICIPANTS_INVALID' });
      });

      it('answers 400 GAME_RESULT_TIED to a tie without a tiebreak', async () => {
        const body = draftBody({ result: { homeRuns: 2, awayRuns: 2, inningsPlayed: 7, type: 'regular' } });

        const response = await save(scorer.token, body);

        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({ code: 'GAME_RESULT_TIED' });
      });

      it('answers 409 GAME_TIEBREAK_NOT_ALLOWED to a coin toss when the tournament plays extra innings only', async () => {
        await send('patch', `${under(organizationA, 'tournaments')}/${fixture.tournamentId}/settings`, board.token)
          .send({ changes: { gameTiebreak: { method: 'extraInnings' } }, reason: 'Fake reason: league rule' })
          .expect(200);
        const body = draftBody({
          result: {
            homeRuns: 2,
            awayRuns: 2,
            inningsPlayed: 7,
            type: 'regular',
            tiebreak: { method: 'coinToss', winnerEntryId: fixture.homeEntryId },
          },
        });

        const response = await save(scorer.token, body);

        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({ code: 'GAME_TIEBREAK_NOT_ALLOWED' });
      });

      it.each([
        ['runs above 99', { result: { homeRuns: 100, awayRuns: 3, inningsPlayed: 7, type: 'regular' } }],
        ['zero innings', { result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 0, type: 'regular' } }],
        ['a forfeit', { result: { homeRuns: 9, awayRuns: 0, inningsPlayed: 7, type: 'forfeit' } }],
        ['an unknown field', { extra: true }],
        ['participants that are not a list', { participants: {} }],
        [
          'a tiebreak when the runs differ',
          {
            result: {
              homeRuns: 5,
              awayRuns: 3,
              inningsPlayed: 7,
              type: 'regular',
              tiebreak: { method: 'coinToss', winnerEntryId: new Types.ObjectId().toHexString() },
            },
          },
        ],
      ])('answers 400 VALIDATION_FAILED to %s', async (_case, change) => {
        const response = await save(scorer.token, draftBody(change));

        expect(response.status).toBe(400);
        expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      });
    });
  });

  describe('GET …/report', () => {
    it('answers 404 GAME_REPORT_NOT_FOUND before the first save, with no-store', async () => {
      const response = await send('get', reportOf(), scorer.token);

      expect(response.status).toBe(404);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({ code: 'GAME_REPORT_NOT_FOUND' });
    });

    it('returns the draft to the assigned scorer and to the board without the scorer role', async () => {
      await save(scorer.token).expect(200);

      const ofScorer = await send('get', reportOf(), scorer.token).expect(200);
      const ofBoard = await send('get', reportOf(), board.token).expect(200);

      expect(ofScorer.headers['cache-control']).toBe('no-store');
      expect(ofScorer.body).toMatchObject({ status: 'draft', revision: 1 });
      expect(ofBoard.body).toStrictEqual(ofScorer.body);
    });

    it('hides from the scorer a player linked by CURP and not approved, but names it to the board', async () => {
      await save(scorer.token).expect(200);
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.away[0]) },
        { $set: { linkedByCurp: true } },
      );

      const ofScorer = await send('get', reportOf(), scorer.token).expect(200);
      const ofBoard = await send('get', reportOf(), board.token).expect(200);

      const playersOf = (body: unknown): unknown[] =>
        isRecord(body) && Array.isArray(body.participants)
          ? (body.participants as unknown[]).map((item) => (isRecord(item) ? item.player : undefined))
          : [];
      expect(playersOf(ofScorer.body)[1]).toBeNull();
      expect(playersOf(ofBoard.body)[1]).toMatchObject({ lastName: 'Player 1' });
    });

    it.each([
      [
        'a manager',
        async (): Promise<Account> => {
          const teamId = await createIn(organizationA, board.token, 'teams', buildTeamInput());
          return account([{ organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId }]);
        },
      ],
      [
        'another scorer',
        (): Promise<Account> => account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]),
      ],
    ])('answers 403 FORBIDDEN to %s', async (_case, make) => {
      await save(scorer.token).expect(200);
      const other = await make();

      const response = await send('get', reportOf(), other.token);

      expect(response.status).toBe(403);
      expectErrorBody(response.body as unknown, 'FORBIDDEN');
    });

    it('answers 401 without a token and 404 for a game of another league', async () => {
      const anonymous = await send('get', reportOf(), null);
      const otherLeague = await send(
        'get',
        `${under(organizationB, 'tournaments')}/${fixture.tournamentId}/games/${gameId}/report`,
        boardOfB.token,
      );

      expect(anonymous.status).toBe(401);
      expect(otherLeague.status).toBe(404);
      expect(otherLeague.body).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
    });
  });

  describe('GET …/report/roster', () => {
    it('lists each side’s entries that may play that day, by number, with no-store', async () => {
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.home[1]) },
        { $set: { status: 'rejected', active: false } },
      );

      const response = await send('get', `${reportOf()}/roster`, scorer.token).expect(200);

      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({
        home: { entryId: fixture.homeEntryId, players: [{ rosterEntryId: fixture.home[0], number: 1 }] },
        away: {
          entryId: fixture.awayEntryId,
          players: [
            { rosterEntryId: fixture.away[0], number: 1, status: 'proposed', player: { lastName: 'Player 1' } },
            { rosterEntryId: fixture.away[1], number: 2 },
          ],
        },
      });
      const body = response.body as { home: { players: unknown[] } };
      expect(body.home.players).toHaveLength(1);
    });

    it('answers 400 VALIDATION_FAILED to a game id that is not an ObjectId', async () => {
      const response = await send('get', `${gamesOf()}/not-an-id/report/roster`, scorer.token);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('answers 403 FORBIDDEN to a scorer who is not assigned', async () => {
      const other = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);

      const response = await send('get', `${reportOf()}/roster`, other.token);

      expect(response.status).toBe(403);
    });

    it('hides from the scorer a player linked by CURP and not approved, but names it to the board', async () => {
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.away[0]) },
        { $set: { linkedByCurp: true } },
      );

      const ofScorer = await send('get', `${reportOf()}/roster`, scorer.token).expect(200);
      const ofBoard = await send('get', `${reportOf()}/roster`, board.token).expect(200);

      expect(ofScorer.body).toMatchObject({
        away: { players: [{ rosterEntryId: fixture.away[0], player: null }, { player: { lastName: 'Player 2' } }] },
      });
      expect(ofBoard.body).toMatchObject({
        away: {
          players: [
            { rosterEntryId: fixture.away[0], player: { lastName: 'Player 1' } },
            { player: { lastName: 'Player 2' } },
          ],
        },
      });
    });

    it('returns only the public fields of each roster player, with no CURP or account data', async () => {
      const response = await send('get', `${reportOf()}/roster`, board.token).expect(200);

      const body = response.body as { home: { players: Record<string, unknown>[] } };
      for (const item of body.home.players) {
        expect(Object.keys(item).sort()).toEqual(['number', 'player', 'rosterEntryId', 'status']);
        expect(Object.keys(item.player as object).sort()).toEqual(['firstName', 'id', 'lastName']);
      }
      expect(JSON.stringify(response.body)).not.toMatch(/curp|email|leagueId|playerId/i);
    });

    it('answers 403 FORBIDDEN to a manager of the league', async () => {
      const teamId = await createIn(organizationA, board.token, 'teams', buildTeamInput());
      const manager = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId }]);

      const response = await send('get', `${reportOf()}/roster`, manager.token);

      expect(response.status).toBe(403);
      expectErrorBody(response.body as unknown, 'FORBIDDEN');
    });

    it('answers 401 without a token', async () => {
      const response = await send('get', `${reportOf()}/roster`, null);

      expect(response.status).toBe(401);
    });

    it('answers 404 TOURNAMENT_NOT_FOUND to a game of another league reached through the own league', async () => {
      const path = `${under(organizationB, 'tournaments')}/${fixture.tournamentId}/games/${gameId}/report/roster`;

      const response = await send('get', path, boardOfB.token);

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
    });

    it('offers a player released on the game day, but not one released the day before', async () => {
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.home[0]) },
        { $set: { status: 'released', active: false, to: GAME_DATE } },
      );
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.home[1]) },
        { $set: { status: 'released', active: false, to: '2027-03-06' } },
      );

      const response = await send('get', `${reportOf()}/roster`, scorer.token).expect(200);

      const body = response.body as { home: { players: { rosterEntryId: string }[] } };
      expect(body.home.players.map(({ rosterEntryId }) => rosterEntryId)).toEqual([fixture.home[0]]);
    });
  });

  describe('PUT …/report (verification extras)', () => {
    /** A token signed at the fake clock's current time (one signed before a clock jump is refused). */
    async function freshToken(userId: string): Promise<string> {
      const user = await users.findById(userId);
      if (user === null) throw new Error('expected the account');
      return (await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion })).token;
    }

    it.each([
      ['a playerId', { playerId: new Types.ObjectId().toHexString() }],
      ['a number', { number: 99 }],
    ])('answers 400 VALIDATION_FAILED to a participant that sends %s', async (_case, extra) => {
      const body = draftBody({
        participants: [
          { teamEntryId: fixture.homeEntryId, rosterEntryId: fixture.home[0], ...extra },
          { teamEntryId: fixture.awayEntryId, rosterEntryId: fixture.away[0] },
        ],
      });

      const response = await save(scorer.token, body);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      expect(await reportModel.countDocuments()).toBe(0);
    });

    it('accepts a player released on the game day itself', async () => {
      await rosterModel.collection.updateOne(
        { _id: new Types.ObjectId(fixture.away[0]) },
        { $set: { status: 'released', active: false, to: GAME_DATE } },
      );

      await save(scorer.token).expect(200);
    });

    it('answers 409 TOURNAMENT_CLOSED in a cancelled tournament', async () => {
      await setTournamentStatus('cancelled');

      const response = await save(scorer.token);

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'TOURNAMENT_CLOSED' });
    });

    it('accepts a save on the game day itself in the league calendar, even when UTC is already the next day', async () => {
      // 23:30 on March 7 in Mérida is 05:30 on March 8 in UTC.
      clock.set(new Date('2027-03-08T05:30:00.000Z'));

      await save(await freshToken(scorer.id)).expect(200);
    });

    it('answers 409 GAME_NOT_STARTED late on the day before in the league, when UTC is already the game day', async () => {
      const tomorrow = await schedule('2027-03-14', scorer.id);
      // 23:30 on March 13 in Mérida is 05:30 on March 14 in UTC.
      clock.set(new Date('2027-03-14T05:30:00.000Z'));

      const response = await save(await freshToken(scorer.id), draftBody(), reportOf(tomorrow));

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'GAME_NOT_STARTED' });
    });

    it('keeps one draft when two first saves arrive at once: one 200, the other a coded 409', async () => {
      const responses = await Promise.all([save(scorer.token), save(scorer.token)]);

      const statuses = responses.map(({ status }) => status).sort();
      expect(statuses).toEqual([200, 409]);
      const refused = responses.find(({ status }) => status === 409);
      expect(refused?.body).toMatchObject({ code: 'GAME_REPORT_REVISION_CONFLICT' });
      expect(await reportModel.countDocuments()).toBe(1);
    });

    it('answers 403 FORBIDDEN on PUT to a super admin who is not the game’s scorer, but lets them read', async () => {
      const user = await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] }));
      const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
      await save(scorer.token).expect(200);

      const write = await save(token, draftBody({ revision: 1 }));
      const read = await send('get', reportOf(), token);

      expect(write.status).toBe(403);
      expectErrorBody(write.body as unknown, 'FORBIDDEN');
      expect(read.status).toBe(200);
      expect((await reportModel.findOne().lean().exec())?.revision).toBe(1);
    });
  });
});
