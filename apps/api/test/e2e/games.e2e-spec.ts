import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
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
import { Game } from '../../src/modules/games/schemas/game.schema';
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

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
/** The tournaments of these tests run from March 1 to July 31 of this year. */
const SEASON_YEAR = 2027;
/** Every test sets up its tournament, teams and venue through the API: more requests than the default limit. */
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The `id` of a response body, failing the test when it has none. */
function idOf(body: unknown): string {
  if (!isRecord(body) || typeof body.id !== 'string') throw new Error('expected a body with an id');
  return body.id;
}

function itemsOf(body: unknown): Record<string, unknown>[] {
  if (!isRecord(body) || !Array.isArray(body.items)) throw new Error('expected a page body');
  return (body.items as unknown[]).filter(isRecord);
}

type Resource = 'tournaments' | 'seasons' | 'categories' | 'teams' | 'venues';

function under(organizationId: string, resource: Resource): string {
  return `/api/organizations/${organizationId}/${resource}`;
}

function gamesOf(organizationId: string, tournamentId: string): string {
  return `${under(organizationId, 'tournaments')}/${tournamentId}/games`;
}

interface Client {
  get(path: string): request.Test;
  post(path: string): request.Test;
  patch(path: string): request.Test;
}

/** What one league needs to schedule a game: a tournament, two registered teams and a venue. */
interface Fixture {
  readonly tournamentId: string;
  readonly homeTeamId: string;
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  readonly venueId: string;
}

describe('Games (e2e)', () => {
  let app: NestExpressApplication;
  let gameModel: Model<Game>;
  let venueModel: Model<Venue>;
  let auditLogModel: Model<AuditLog>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let organizationA: string;
  let organizationB: string;
  let referencesA: TournamentReferences;
  let referencesB: TournamentReferences;
  let boardToken: string;
  let scorerToken: string;
  let managerToken: string;
  let outsiderToken: string;
  let superAdminToken: string;
  let boardOfBToken: string;
  let fixture: Fixture;
  let route: string;

  function client(token: string): Client {
    const server = app.getHttpServer();
    const withToken = (test: request.Test): request.Test => test.set('Authorization', `Bearer ${token}`);
    return {
      get: (path) => withToken(request(server).get(path)),
      post: (path) => withToken(request(server).post(path)),
      patch: (path) => withToken(request(server).patch(path)),
    };
  }

  function asBoard(): Client {
    return client(boardToken);
  }

  async function tokenFor(user: Pick<UserRecord, 'id' | 'tokenVersion'>): Promise<string> {
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    return token;
  }

  async function memberWith(role: string, organizationId: string, teamId?: string): Promise<string> {
    const user = await users.create(buildUserInput());
    await organizations.addMembership(
      organizationId,
      { userId: user.id, role, ...(teamId === undefined ? {} : { scope: { type: 'team', id: teamId } }) },
      SYSTEM_CONTEXT,
    );
    return tokenFor(user);
  }

  async function createReferences(organizationId: string, token: string): Promise<TournamentReferences> {
    const season = await client(token).post(under(organizationId, 'seasons')).send({ year: SEASON_YEAR }).expect(201);
    const category = await client(token)
      .post(under(organizationId, 'categories'))
      .send(buildCategoryInput())
      .expect(201);
    return { seasonId: idOf(season.body as unknown), categoryId: idOf(category.body as unknown) };
  }

  async function createIn(organizationId: string, token: string, resource: Resource, body: object): Promise<string> {
    const response = await client(token).post(under(organizationId, resource)).send(body).expect(201);
    return idOf(response.body as unknown);
  }

  async function register(organizationId: string, token: string, tournamentId: string, teamId: string) {
    const response = await client(token)
      .post(`${under(organizationId, 'tournaments')}/${tournamentId}/team-entries`)
      .send({ teamId })
      .expect(201);
    return idOf(response.body as unknown);
  }

  /** A tournament of the league with two registered teams and an active venue. */
  async function createFixture(organizationId = organizationA, token = boardToken): Promise<Fixture> {
    const references = organizationId === organizationA ? referencesA : referencesB;
    const tournamentId = await createIn(
      organizationId,
      token,
      'tournaments',
      buildTournamentInput(references, {}, SEASON_YEAR),
    );
    const homeTeamId = await createIn(
      organizationId,
      token,
      'teams',
      buildTeamInput({ colors: { primary: '#aa0000' } }),
    );
    const awayTeamId = await createIn(
      organizationId,
      token,
      'teams',
      buildTeamInput({ colors: { primary: '#0000aa' } }),
    );
    return {
      tournamentId,
      homeTeamId,
      homeEntryId: await register(organizationId, token, tournamentId, homeTeamId),
      awayEntryId: await register(organizationId, token, tournamentId, awayTeamId),
      venueId: await createIn(organizationId, token, 'venues', buildVenueInput()),
    };
  }

  function gameBody(overrides: Record<string, unknown> = {}, of: Fixture = fixture): Record<string, unknown> {
    return {
      homeEntryId: of.homeEntryId,
      awayEntryId: of.awayEntryId,
      startDate: '2027-03-07',
      startTime: '10:00',
      venueId: of.venueId,
      ...overrides,
    };
  }

  function schedule(body: Record<string, unknown> = gameBody(), target = route, token = boardToken): request.Test {
    return client(token).post(target).send(body);
  }

  async function storedVenue(id: string): Promise<Record<string, unknown> | null> {
    return venueModel.collection.findOne({ _id: new Types.ObjectId(id) });
  }

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED } });
    gameModel = app.get<Model<Game>>(getModelToken(Game.name));
    venueModel = app.get<Model<Venue>>(getModelToken(Venue.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // The unique indexes back the 409 checks of the setup; transactions need the collections to exist.
    await Promise.all(
      [
        Game.name,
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
    boardToken = await memberWith(LEAGUE_ROLES.BOARD, organizationA);
    scorerToken = await memberWith(LEAGUE_ROLES.SCORER, organizationA);
    boardOfBToken = await memberWith(LEAGUE_ROLES.BOARD, organizationB);
    outsiderToken = await tokenFor(await users.create(buildUserInput()));
    superAdminToken = await tokenFor(
      await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] })),
    );
    referencesA = await createReferences(organizationA, boardToken);
    referencesB = await createReferences(organizationB, boardOfBToken);
    const managedTeam = await createIn(organizationA, boardToken, 'teams', buildTeamInput());
    managerToken = await memberWith(LEAGUE_ROLES.MANAGER, organizationA, managedTeam);
  });

  beforeEach(async () => {
    await Promise.all([gameModel.deleteMany({}), venueModel.deleteMany({})]);
    fixture = await createFixture();
    route = gamesOf(organizationA, fixture.tournamentId);
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('access control', () => {
    it.each([
      ['GET', 'list'],
      ['GET', 'one'],
      ['POST', 'list'],
    ] as const)('answers 401 UNAUTHENTICATED to %s %s without a token', async (method, kind) => {
      const server = request(app.getHttpServer());
      const target = kind === 'list' ? route : `${route}/${MISSING_ID}`;

      const response = await (method === 'GET' ? server.get(target) : server.post(target).send(gameBody()));

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it('answers 403 FORBIDDEN to a user of no league, on reads and writes', async () => {
      const list = await client(outsiderToken).get(route);
      const one = await client(outsiderToken).get(`${route}/${MISSING_ID}`);
      const write = await schedule(gameBody(), route, outsiderToken);

      expect(list.status).toBe(403);
      expect(one.status).toBe(403);
      expect(write.status).toBe(403);
      expectErrorBody(list.body as unknown, 'FORBIDDEN');
    });

    it("answers 403 FORBIDDEN to the board of another league on this league's routes", async () => {
      const response = await schedule(gameBody(), route, boardOfBToken);

      expect(response.status).toBe(403);
      expectErrorBody(response.body as unknown, 'FORBIDDEN');
    });

    it.each([
      ['scorer', (): string => scorerToken],
      ['manager', (): string => managerToken],
    ])('lets a %s read the games but not schedule one', async (_role, token) => {
      await schedule().expect(201);

      const list = await client(token()).get(route);
      const write = await schedule(gameBody({ startTime: '12:00' }), route, token());

      expect(list.status).toBe(200);
      expect(itemsOf(list.body as unknown)).toHaveLength(1);
      expect(write.status).toBe(403);
      expectErrorBody(write.body as unknown, 'FORBIDDEN');
      expect(await gameModel.countDocuments().exec()).toBe(1);
    });

    it('lets a super admin schedule, and answers 404 ORGANIZATION_NOT_FOUND for a missing league', async () => {
      const created = await schedule(gameBody(), route, superAdminToken);
      const missing = await schedule(gameBody(), gamesOf(MISSING_ID, fixture.tournamentId), superAdminToken);

      expect(created.status).toBe(201);
      expect(missing.status).toBe(404);
      expectErrorBody(missing.body as unknown, 'ORGANIZATION_NOT_FOUND');
    });
  });

  describe('POST', () => {
    it('answers 201 with a scheduled game at revision 1 at the Mérida wall time, and audits field names only', async () => {
      const response = await schedule(
        gameBody({ homeEntryId: fixture.homeEntryId.toUpperCase(), venueId: fixture.venueId.toUpperCase() }),
      );

      expect(response.status).toBe(201);
      const body = response.body as unknown;
      expect(body).toStrictEqual({
        id: expect.any(String),
        leagueId: organizationA,
        tournamentId: fixture.tournamentId,
        status: 'scheduled',
        revision: 1,
        startsAt: '2027-03-07T16:00:00.000Z',
        startDate: '2027-03-07',
        startTime: '10:00',
        venue: { id: fixture.venueId, name: expect.any(String) },
        home: {
          entryId: fixture.homeEntryId,
          team: {
            id: fixture.homeTeamId,
            name: expect.any(String),
            slug: expect.any(String),
            colors: { primary: '#aa0000' },
          },
        },
        away: {
          entryId: fixture.awayEntryId,
          team: {
            id: expect.any(String),
            name: expect.any(String),
            slug: expect.any(String),
            colors: { primary: '#0000aa' },
          },
        },
        umpires: [],
        changeHistory: [],
        createdAt: expect.stringMatching(ISO_DATE),
        updatedAt: expect.stringMatching(ISO_DATE),
      });
      const entries = await auditLogModel
        .find({ entityId: idOf(body) })
        .lean<Record<string, unknown>[]>()
        .exec();
      expect(entries).toEqual([
        expect.objectContaining({
          action: 'game.created',
          entityType: 'game',
          changedFields: ['tournamentId', 'homeEntryId', 'awayEntryId', 'venueId', 'startsAt', 'status'],
        }),
      ]);
      expect(entries[0]).not.toHaveProperty('before');
      expect(entries[0]).not.toHaveProperty('after');
    });

    it("locks the venue without moving its updatedAt and never returns the venue's revision", async () => {
      const before = await storedVenue(fixture.venueId);

      await schedule().expect(201);
      const venue = await asBoard()
        .get(`${under(organizationA, 'venues')}/${fixture.venueId}`)
        .expect(200);

      const after = await storedVenue(fixture.venueId);
      expect(after?.revision).toBe(1);
      expect(after?.updatedAt).toEqual(before?.updatedAt);
      expect(venue.body).not.toHaveProperty('revision');
    });

    it.each([
      ['an invalid ObjectId', { homeEntryId: 'fake-id' }, 'homeEntryId'],
      ['a time of 25:00', { startTime: '25:00' }, 'startTime'],
      ['a malformed date', { startDate: '2027-3-7' }, 'startDate'],
      ['a missing venue', { venueId: undefined }, 'venueId'],
      ['an unknown field', { umpires: [] }, 'umpires'],
    ])('answers 400 VALIDATION_FAILED for %s', async (_case, overrides, field) => {
      const response = await schedule(gameBody(overrides));

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      expect(response.body).toMatchObject({ details: { fields: [expect.objectContaining({ field })] } });
      expect(await gameModel.countDocuments().exec()).toBe(0);
    });

    it('answers 400 VALIDATION_FAILED on startDate for a date that does not exist', async () => {
      const response = await schedule(gameBody({ startDate: '2027-02-30' }));

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'startDate', constraints: ['isCalendarDate'] }] },
      });
    });

    it('answers 400 GAME_TEAMS_SAME when home and away are the same entry', async () => {
      const response = await schedule(gameBody({ awayEntryId: fixture.homeEntryId.toUpperCase() }));

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'GAME_TEAMS_SAME' });
    });

    it.each(['2027-02-28', '2027-08-01'])(
      'answers 400 GAME_DATE_OUTSIDE_TOURNAMENT for %s, outside March 1 to July 31',
      async (startDate) => {
        const response = await schedule(gameBody({ startDate }));

        expect(response.status).toBe(400);
        expect(response.body).toStrictEqual({ code: 'GAME_DATE_OUTSIDE_TOURNAMENT' });
      },
    );

    it('accepts the first and the last day of the tournament', async () => {
      await schedule(gameBody({ startDate: '2027-03-01', startTime: '00:00' })).expect(201);
      await schedule(gameBody({ startDate: '2027-07-31', startTime: '23:59' })).expect(201);
    });

    it('answers 404 TOURNAMENT_NOT_FOUND for a missing tournament or one of another league', async () => {
      const ofB = await createFixture(organizationB, boardOfBToken);

      const missing = await schedule(gameBody(), gamesOf(organizationA, MISSING_ID));
      const otherLeague = await schedule(gameBody(), gamesOf(organizationA, ofB.tournamentId));

      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(otherLeague.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
    });

    it('answers 404 TEAM_ENTRY_NOT_FOUND for an entry of another tournament or a missing one', async () => {
      const other = await createFixture();

      const ofOther = await schedule(gameBody({ awayEntryId: other.awayEntryId }));
      const missing = await schedule(gameBody({ homeEntryId: MISSING_ID }));

      expect(ofOther.status).toBe(404);
      expect(ofOther.body).toStrictEqual({ code: 'TEAM_ENTRY_NOT_FOUND' });
      expect(missing.body).toStrictEqual({ code: 'TEAM_ENTRY_NOT_FOUND' });
    });

    it("answers 404 VENUE_NOT_FOUND for a missing venue or another league's venue", async () => {
      const venueOfB = await createIn(organizationB, boardOfBToken, 'venues', buildVenueInput());

      const missing = await schedule(gameBody({ venueId: MISSING_ID }));
      const otherLeague = await schedule(gameBody({ venueId: venueOfB }));

      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'VENUE_NOT_FOUND' });
      expect(otherLeague.body).toStrictEqual({ code: 'VENUE_NOT_FOUND' });
      expect((await storedVenue(venueOfB))?.revision).toBe(0);
    });

    it('answers 409 TOURNAMENT_CLOSED for a cancelled tournament', async () => {
      await asBoard()
        .patch(`${under(organizationA, 'tournaments')}/${fixture.tournamentId}/status`)
        .send({ status: 'cancelled' })
        .expect(200);

      const response = await schedule();

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_CLOSED' });
    });

    it('answers 409 VENUE_INACTIVE for a deactivated venue and stores nothing', async () => {
      await asBoard()
        .patch(`${under(organizationA, 'venues')}/${fixture.venueId}`)
        .send({ active: false })
        .expect(200);

      const response = await schedule();

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'VENUE_INACTIVE' });
      expect(await gameModel.countDocuments().exec()).toBe(0);
      expect((await storedVenue(fixture.venueId))?.revision).toBe(0);
    });

    it('schedules a team that was deactivated after it joined the tournament', async () => {
      await asBoard()
        .patch(`${under(organizationA, 'teams')}/${fixture.homeTeamId}`)
        .send({ active: false })
        .expect(200);

      const response = await schedule();

      expect(response.status).toBe(201);
    });

    it('keeps a 23:30 game on the last day of the tournament although it is the next day in UTC', async () => {
      const response = await schedule(gameBody({ startDate: '2027-07-31', startTime: '23:30' }));

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        startsAt: '2027-08-01T05:30:00.000Z',
        startDate: '2027-07-31',
        startTime: '23:30',
      });
    });

    it('answers 400 GAME_TEAMS_SAME before looking up the entry when both sides are the same missing id', async () => {
      const response = await schedule(gameBody({ homeEntryId: MISSING_ID, awayEntryId: MISSING_ID }));

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'GAME_TEAMS_SAME' });
    });

    it("never returns the venue's internal revision in the venue list or the venue update", async () => {
      await schedule().expect(201);

      const list = await asBoard().get(under(organizationA, 'venues')).expect(200);
      const updated = await asBoard()
        .patch(`${under(organizationA, 'venues')}/${fixture.venueId}`)
        .send({ active: false })
        .expect(200);

      expect(itemsOf(list.body as unknown)).toHaveLength(1);
      expect(itemsOf(list.body as unknown)[0]).not.toHaveProperty('revision');
      expect(updated.body).not.toHaveProperty('revision');
    });

    it('answers 400 VALIDATION_FAILED for a body with a null field', async () => {
      const response = await schedule(gameBody({ startTime: null }));

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ details: { fields: [expect.objectContaining({ field: 'startTime' })] } });
    });
  });

  describe('GET', () => {
    it('lists the games by start time with their teams and venue, optionally by status', async () => {
      const late = idOf((await schedule(gameBody({ startDate: '2027-03-14' })).expect(201)).body as unknown);
      const early = idOf((await schedule(gameBody({ startTime: '08:30' })).expect(201)).body as unknown);
      await gameModel.updateOne({ _id: late }, { $set: { status: 'postponed' } }).exec();

      const all = await asBoard().get(route).expect(200);
      const postponed = await asBoard().get(route).query({ status: 'postponed' }).expect(200);

      expect(itemsOf(all.body as unknown).map(({ id }) => id)).toEqual([early, late]);
      expect(all.body).toMatchObject({ total: 2, page: 1, limit: 20 });
      expect(itemsOf(all.body as unknown)[0]).toMatchObject({ startTime: '08:30', venue: { id: fixture.venueId } });
      expect(itemsOf(postponed.body as unknown).map(({ id }) => id)).toEqual([late]);
    });

    it('answers 400 VALIDATION_FAILED for an empty status filter', async () => {
      const response = await asBoard().get(route).query({ status: '' });

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('pages games at the same time in id order without overlap', async () => {
      const ids: string[] = [];
      for (let index = 0; index < 3; index++) {
        const id = idOf((await schedule().expect(201)).body as unknown);
        ids.push(id);
        // Postponed, so the next one at the same time and venue is not double booked.
        await gameModel.updateOne({ _id: id }, { $set: { status: 'postponed' } }).exec();
      }

      const first = await asBoard().get(route).query({ page: 1, limit: 2 }).expect(200);
      const second = await asBoard().get(route).query({ page: 2, limit: 2 }).expect(200);

      const paged = [...itemsOf(first.body as unknown), ...itemsOf(second.body as unknown)].map(({ id }) => id);
      expect(paged).toEqual([...ids].sort());
    });

    it('answers 400 VALIDATION_FAILED for an unknown status filter', async () => {
      const response = await asBoard().get(route).query({ status: 'published' });

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('answers 404 TOURNAMENT_NOT_FOUND to the list of a missing tournament', async () => {
      const response = await asBoard().get(gamesOf(organizationA, MISSING_ID));

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
    });

    it('returns one game by id', async () => {
      const created = (await schedule().expect(201)).body as unknown;

      const response = await client(scorerToken).get(`${route}/${idOf(created)}`);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual(created);
    });

    it("answers 404 GAME_NOT_FOUND for another league's game through this league's route", async () => {
      const ofB = await createFixture(organizationB, boardOfBToken);
      const gameOfB = idOf(
        (await schedule(gameBody({}, ofB), gamesOf(organizationB, ofB.tournamentId), boardOfBToken).expect(201))
          .body as unknown,
      );

      const response = await asBoard().get(`${route}/${gameOfB}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'GAME_NOT_FOUND' });
    });

    it("answers 404 GAME_NOT_FOUND for another tournament's game through this tournament's route", async () => {
      const other = await createFixture();
      const gameOfOther = idOf(
        (await schedule(gameBody({}, other), gamesOf(organizationA, other.tournamentId)).expect(201)).body as unknown,
      );

      const response = await asBoard().get(`${route}/${gameOfOther}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'GAME_NOT_FOUND' });
    });
  });

  describe('double booking', () => {
    /** Registers one more team in the tournament of `of` and returns its entry. */
    async function anotherEntry(of: Fixture = fixture): Promise<string> {
      const teamId = await createIn(organizationA, boardToken, 'teams', buildTeamInput());
      return register(organizationA, boardToken, of.tournamentId, teamId);
    }

    async function setStoredStatus(id: string, status: 'postponed' | 'cancelled'): Promise<void> {
      await gameModel.updateOne({ _id: id }, { $set: { status } }).exec();
    }

    it('answers 409 GAME_TEAM_BUSY with the clashing game when a team plays again 1 hour later, at another venue', async () => {
      const first = idOf((await schedule().expect(201)).body as unknown);
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());
      const third = await anotherEntry();

      const response = await schedule(
        gameBody({ homeEntryId: fixture.awayEntryId, awayEntryId: third, startTime: '11:00', venueId: otherVenue }),
      );

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({
        code: 'GAME_TEAM_BUSY',
        details: { gameId: first, tournamentId: fixture.tournamentId },
      });
      expect(await gameModel.countDocuments().exec()).toBe(1);
    });

    it('answers 409 GAME_VENUE_BUSY with the game of another tournament of the league at the venue', async () => {
      const first = idOf((await schedule().expect(201)).body as unknown);
      const other = await createFixture();

      const response = await schedule(
        gameBody({ startTime: '11:59', venueId: fixture.venueId }, other),
        gamesOf(organizationA, other.tournamentId),
      );

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({
        code: 'GAME_VENUE_BUSY',
        details: { gameId: first, tournamentId: fixture.tournamentId },
      });
    });

    it('schedules the same teams at the same venue exactly 120 minutes before or after', async () => {
      await schedule().expect(201);

      const later = await schedule(gameBody({ startTime: '12:00' }));
      const earlier = await schedule(gameBody({ startTime: '08:00' }));

      expect(later.status).toBe(201);
      expect(earlier.status).toBe(201);
    });

    it.each(['postponed', 'cancelled'] as const)('does not keep the slot of a %s game', async (status) => {
      await setStoredStatus(idOf((await schedule().expect(201)).body as unknown), status);

      const response = await schedule();

      expect(response.status).toBe(201);
    });

    it("ignores another league's game stored with the same venue id and start", async () => {
      await gameModel.collection.insertOne({
        leagueId: new Types.ObjectId(organizationB),
        tournamentId: new Types.ObjectId(),
        homeEntryId: new Types.ObjectId(),
        awayEntryId: new Types.ObjectId(),
        venueId: new Types.ObjectId(fixture.venueId),
        startsAt: new Date('2027-03-07T16:00:00.000Z'),
        umpires: [],
        status: 'scheduled',
        revision: 1,
        changeHistory: [],
      });

      const response = await schedule();

      expect(response.status).toBe(201);
    });

    it('lets one of two concurrent games at the same venue and start in two tournaments commit; the other gets 409', async () => {
      const other = await createFixture();
      const otherRoute = gamesOf(organizationA, other.tournamentId);

      for (const startTime of ['08:00', '12:00', '16:00', '20:00']) {
        const [first, second] = await Promise.all([
          schedule(gameBody({ startTime })),
          schedule(gameBody({ startTime, venueId: fixture.venueId }, other), otherRoute),
        ]);

        expect([first.status, second.status].sort()).toEqual([201, 409]);
        expect((first.status === 409 ? first : second).body).toMatchObject({ code: 'GAME_VENUE_BUSY' });
      }
      expect(await gameModel.countDocuments({ status: 'scheduled' }).exec()).toBe(4);
    });

    it('lets one of two concurrent games one hour apart at the venue in two tournaments commit; the other gets 409 with the winner', async () => {
      const other = await createFixture();
      const otherRoute = gamesOf(organizationA, other.tournamentId);

      for (const [first, second] of [
        ['08:00', '09:00'],
        ['12:00', '13:00'],
        ['16:00', '17:00'],
      ] as const) {
        const responses = await Promise.all([
          schedule(gameBody({ startTime: first })),
          schedule(gameBody({ startTime: second, venueId: fixture.venueId }, other), otherRoute),
        ]);

        const created = responses.find((response) => response.status === 201);
        const rejected = responses.find((response) => response.status === 409);
        expect(created).toBeDefined();
        expect(rejected?.body).toMatchObject({
          code: 'GAME_VENUE_BUSY',
          details: { gameId: idOf(created?.body as unknown) },
        });
      }
      expect(await gameModel.countDocuments().exec()).toBe(3);
    });

    it('lets one of two concurrent games of the same team at two venues commit; the other gets 409 GAME_TEAM_BUSY', async () => {
      const third = await anotherEntry();
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());

      for (const [first, second] of [
        ['08:00', '09:30'],
        ['12:00', '13:30'],
        ['16:00', '17:30'],
      ] as const) {
        const responses = await Promise.all([
          schedule(gameBody({ startTime: first })),
          schedule(gameBody({ awayEntryId: third, startTime: second, venueId: otherVenue })),
        ]);

        const created = responses.find((response) => response.status === 201);
        const rejected = responses.find((response) => response.status === 409);
        expect(created).toBeDefined();
        expect(rejected?.body).toStrictEqual({
          code: 'GAME_TEAM_BUSY',
          details: { gameId: idOf(created?.body as unknown), tournamentId: fixture.tournamentId },
        });
      }
      expect(await gameModel.countDocuments().exec()).toBe(3);
    });

    it('answers 409 GAME_TEAM_BUSY when the home team of the new game played away 119 minutes later', async () => {
      const third = await anotherEntry();
      const first = idOf(
        (
          await schedule(gameBody({ homeEntryId: third, awayEntryId: fixture.homeEntryId, startTime: '11:59' })).expect(
            201,
          )
        ).body as unknown,
      );
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());

      const response = await schedule(gameBody({ venueId: otherVenue }));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({
        code: 'GAME_TEAM_BUSY',
        details: { gameId: first, tournamentId: fixture.tournamentId },
      });
    });

    it('still blocks the venue with a scheduled game left in a finished tournament of the league', async () => {
      const other = await createFixture();
      const first = idOf(
        (
          await schedule(
            gameBody({ venueId: fixture.venueId }, other),
            gamesOf(organizationA, other.tournamentId),
          ).expect(201)
        ).body as unknown,
      );
      await app
        .get<Model<Tournament>>(getModelToken(Tournament.name))
        .updateOne({ _id: other.tournamentId }, { $set: { status: 'finished' } })
        .exec();

      const response = await schedule(gameBody({ startTime: '11:00' }));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({
        code: 'GAME_VENUE_BUSY',
        details: { gameId: first, tournamentId: other.tournamentId },
      });
    });
  });
});
