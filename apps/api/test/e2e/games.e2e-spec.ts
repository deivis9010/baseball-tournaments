import { Writable } from 'node:stream';
import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import { PARAMS_PROVIDER_TOKEN, type Params } from 'nestjs-pino';
import type { Options } from 'pino-http';
import request from 'supertest';
import { buildLoggerParams } from '../../src/common/logging/logger-params';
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
import { Umpire } from '../../src/modules/umpires/schemas/umpire.schema';
import { Venue } from '../../src/modules/venues/schemas/venue.schema';
import { buildCategoryInput } from '../builders/category.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildTeamInput } from '../builders/team.builder';
import { buildTournamentInput, type TournamentReferences } from '../builders/tournament.builder';
import { buildUmpireInput } from '../builders/umpire.builder';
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

type Resource = 'tournaments' | 'seasons' | 'categories' | 'teams' | 'venues' | 'umpires';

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

/** Lets pino write the lines of the last request to the test stream. */
async function flushLogs(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe('Games (e2e)', () => {
  const logLines: string[] = [];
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
    const { pinoHttp } = buildLoggerParams({ logLevel: 'trace', nodeEnv: 'test' });
    if (pinoHttp === undefined || Array.isArray(pinoHttp) || !('level' in pinoHttp)) {
      throw new Error('expected pino-http options');
    }
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback): void {
        logLines.push(chunk.toString());
        callback();
      },
    });
    const options: Options = pinoHttp;
    const params: Params = { pinoHttp: [options, stream] };
    app = await createTestApp({
      config: { rateLimit: UNLIMITED },
      providers: [{ provide: PARAMS_PROVIDER_TOKEN, useValue: params }],
    });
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
        Umpire.name,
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
      const response = await asBoard().get(route).query({ status: 'finished' });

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
  describe('PATCH', () => {
    const REASON = 'Fake reason: field maintenance';

    /** Schedules the default game and returns its id. */
    async function scheduled(body: Record<string, unknown> = gameBody()): Promise<string> {
      return idOf((await schedule(body).expect(201)).body as unknown);
    }

    function edit(gameId: string, body: Record<string, unknown>, token = boardToken, target = route): request.Test {
      return client(token).patch(`${target}/${gameId}`).send(body);
    }

    async function setStoredStatus(id: string, status: 'postponed' | 'cancelled'): Promise<void> {
      await gameModel.updateOne({ _id: id }, { $set: { status } }).exec();
    }

    it('answers 200 with the new time, the next revision and the history, and audits field names only', async () => {
      const gameId = await scheduled();

      const response = await edit(gameId, {
        revision: 1,
        startDate: '2027-03-07',
        startTime: '12:00',
        reason: ` ${REASON} `,
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id: gameId,
        status: 'scheduled',
        revision: 2,
        startsAt: '2027-03-07T18:00:00.000Z',
        startDate: '2027-03-07',
        startTime: '12:00',
        changeHistory: [
          {
            at: expect.stringMatching(ISO_DATE),
            field: 'startsAt',
            from: '2027-03-07T16:00:00.000Z',
            to: '2027-03-07T18:00:00.000Z',
            reason: REASON,
          },
        ],
      });
      expect(Object.keys((response.body as { changeHistory: object[] }).changeHistory[0] ?? {}).sort()).toEqual([
        'at',
        'field',
        'from',
        'reason',
        'to',
      ]);
      const entries = await auditLogModel
        .find({ entityId: gameId, action: 'game.updated' })
        .lean<Record<string, unknown>[]>()
        .exec();
      expect(entries).toEqual([expect.objectContaining({ entityType: 'game', changedFields: ['startsAt'] })]);
      expect(JSON.stringify(entries)).not.toContain('Fake reason');
    });

    it('shows the history to every member on the list and on the game, never with the actor', async () => {
      const gameId = await scheduled();
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());
      await edit(gameId, {
        revision: 1,
        venueId: otherVenue,
        homeEntryId: fixture.awayEntryId,
        awayEntryId: fixture.homeEntryId,
        reason: REASON,
      }).expect(200);

      const list = await client(managerToken).get(route).expect(200);
      const one = await client(scorerToken).get(`${route}/${gameId}`).expect(200);

      const [item] = itemsOf(list.body as unknown);
      expect(item?.changeHistory).toEqual([
        expect.objectContaining({ field: 'venueId', from: fixture.venueId, to: otherVenue }),
        expect.objectContaining({ field: 'homeEntryId', from: fixture.homeEntryId, to: fixture.awayEntryId }),
        expect.objectContaining({ field: 'awayEntryId', from: fixture.awayEntryId, to: fixture.homeEntryId }),
      ]);
      expect(one.body).toStrictEqual(item);
      expect(JSON.stringify(one.body)).not.toContain('actorId');
    });

    it('returns the game as it is, at the same revision, for values equal to the stored ones', async () => {
      const gameId = await scheduled();

      const response = await edit(gameId, { revision: 1, venueId: fixture.venueId.toUpperCase(), reason: REASON });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ revision: 1, changeHistory: [] });
      expect(await auditLogModel.countDocuments({ entityId: gameId, action: 'game.updated' }).exec()).toBe(0);
    });

    it('moves a game less than 120 minutes from its own old start: it never clashes with itself', async () => {
      const gameId = await scheduled();

      const response = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '11:00', reason: REASON });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ startTime: '11:00' });
    });

    it('allows a past date and keeps a postponed game postponed', async () => {
      const gameId = await scheduled();
      await setStoredStatus(gameId, 'postponed');

      const response = await edit(gameId, { revision: 1, startDate: '2027-03-01', startTime: '08:00', reason: REASON });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ status: 'postponed', startDate: '2027-03-01', revision: 2 });
    });

    it('answers 400 GAME_REASON_REQUIRED for a change without a reason or with only spaces, writing nothing', async () => {
      const gameId = await scheduled();

      const missing = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00' });
      const blank = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: '   ' });

      expect(missing.status).toBe(400);
      expect(missing.body).toStrictEqual({ code: 'GAME_REASON_REQUIRED' });
      expect(blank.body).toStrictEqual({ code: 'GAME_REASON_REQUIRED' });
      expect((await gameModel.findById(gameId).lean().exec())?.revision).toBe(1);
    });

    it.each([
      ['only the revision', { revision: 1 }, 'startDate', 'atLeastOneField'],
      ['the revision and a reason', { revision: 1, reason: REASON }, 'venueId', 'atLeastOneField'],
      ['a date without a time', { revision: 1, startDate: '2027-03-07', reason: REASON }, 'startTime', 'isDefined'],
      ['a time without a date', { revision: 1, startTime: '12:00', reason: REASON }, 'startDate', 'isDefined'],
      [
        'a reason of 301 characters',
        { revision: 1, venueId: MISSING_ID, reason: 'x'.repeat(301) },
        'reason',
        'maxLength',
      ],
      ['a missing revision', { venueId: MISSING_ID, reason: REASON }, 'revision', 'isInt'],
      ['a null venue', { revision: 1, venueId: null, reason: REASON }, 'venueId', 'isMongoId'],
      ['an unknown field', { revision: 1, status: 'cancelled' }, 'status', 'whitelistValidation'],
    ])('answers 400 VALIDATION_FAILED for %s', async (_case, body, field, constraint) => {
      const gameId = await scheduled();

      const response = await edit(gameId, body);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      expect(response.body).toMatchObject({
        details: { fields: expect.arrayContaining([{ field, constraints: expect.arrayContaining([constraint]) }]) },
      });
    });

    it('answers 400 GAME_REASON_REQUIRED for a team change without a reason', async () => {
      const third = await register(
        organizationA,
        boardToken,
        fixture.tournamentId,
        await createIn(organizationA, boardToken, 'teams', buildTeamInput()),
      );
      const gameId = await scheduled();

      const response = await edit(gameId, { revision: 1, awayEntryId: third });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'GAME_REASON_REQUIRED' });
    });

    it('answers 400 GAME_TEAMS_SAME when the edit leaves both sides with the same entry', async () => {
      const gameId = await scheduled();

      const response = await edit(gameId, { revision: 1, awayEntryId: fixture.homeEntryId, reason: REASON });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'GAME_TEAMS_SAME' });
    });

    it('answers 401 without a token', async () => {
      const gameId = await scheduled();

      const response = await request(app.getHttpServer()).patch(`${route}/${gameId}`).send({ revision: 1 });

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it.each([
      ['scorer', (): string => scorerToken],
      ['manager', (): string => managerToken],
    ])('answers 403 FORBIDDEN to a %s', async (_role, token) => {
      const gameId = await scheduled();

      const response = await edit(
        gameId,
        { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON },
        token(),
      );

      expect(response.status).toBe(403);
      expectErrorBody(response.body as unknown, 'FORBIDDEN');
    });

    it("answers 404 GAME_NOT_FOUND for another league's game through this league's route", async () => {
      const ofB = await createFixture(organizationB, boardOfBToken);
      const gameOfB = idOf(
        (await schedule(gameBody({}, ofB), gamesOf(organizationB, ofB.tournamentId), boardOfBToken).expect(201))
          .body as unknown,
      );

      const response = await edit(gameOfB, {
        revision: 1,
        startDate: '2027-03-07',
        startTime: '12:00',
        reason: REASON,
      });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'GAME_NOT_FOUND' });
    });

    it('answers 409 GAME_REVISION_CONFLICT to the second of two edits from the same revision', async () => {
      const gameId = await scheduled();
      await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON }).expect(200);

      const response = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '14:00', reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_REVISION_CONFLICT' });
      expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({
        revision: 2,
        startsAt: new Date('2027-03-07T18:00:00.000Z'),
      });
    });

    it('answers 409 GAME_CANCELLED for a cancelled game', async () => {
      const gameId = await scheduled();
      await setStoredStatus(gameId, 'cancelled');

      const response = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_CANCELLED' });
    });

    it('answers 409 GAME_TEAM_BUSY when the new time is less than 120 minutes from another game of a team', async () => {
      const first = await scheduled();
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());
      const second = await scheduled(gameBody({ startTime: '14:00', venueId: otherVenue }));

      const response = await edit(second, { revision: 1, startDate: '2027-03-07', startTime: '11:00', reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({
        code: 'GAME_TEAM_BUSY',
        details: { gameId: first, tournamentId: fixture.tournamentId },
      });
    });

    it('answers 409 GAME_VENUE_BUSY when the new venue has a game of another tournament that close', async () => {
      const other = await createFixture();
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());
      const clash = idOf(
        (
          await schedule(gameBody({ venueId: otherVenue }, other), gamesOf(organizationA, other.tournamentId)).expect(
            201,
          )
        ).body as unknown,
      );
      const gameId = await scheduled();

      const response = await edit(gameId, { revision: 1, venueId: otherVenue, reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({
        code: 'GAME_VENUE_BUSY',
        details: { gameId: clash, tournamentId: other.tournamentId },
      });
    });

    it('answers 409 TOURNAMENT_CLOSED once the tournament is cancelled', async () => {
      const gameId = await scheduled();
      await asBoard()
        .patch(`${under(organizationA, 'tournaments')}/${fixture.tournamentId}/status`)
        .send({ status: 'cancelled' })
        .expect(200);

      const response = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_CLOSED' });
    });

    it('lets a game left outside a shortened tournament change its venue or teams, but not move to another date outside', async () => {
      const gameId = await scheduled(gameBody({ startDate: '2027-07-20' }));
      await app
        .get<Model<Tournament>>(getModelToken(Tournament.name))
        .updateOne({ _id: fixture.tournamentId }, { $set: { endsOn: '2027-06-30' } })
        .exec();
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());

      const venueOnly = await edit(gameId, { revision: 1, venueId: otherVenue, reason: REASON });
      const teamsOnly = await edit(gameId, {
        revision: 2,
        homeEntryId: fixture.awayEntryId,
        awayEntryId: fixture.homeEntryId,
        reason: REASON,
      });
      const moved = await edit(gameId, { revision: 3, startDate: '2027-07-21', startTime: '10:00', reason: REASON });

      expect(venueOnly.status).toBe(200);
      expect(teamsOnly.status).toBe(200);
      expect(teamsOnly.body).toMatchObject({ startDate: '2027-07-20', venue: { id: otherVenue } });
      expect(moved.status).toBe(400);
      expect(moved.body).toStrictEqual({ code: 'GAME_DATE_OUTSIDE_TOURNAMENT' });
    });

    it('answers 409 VENUE_INACTIVE for a new start at a venue deactivated since, but lets the teams change', async () => {
      const third = await register(
        organizationA,
        boardToken,
        fixture.tournamentId,
        await createIn(organizationA, boardToken, 'teams', buildTeamInput()),
      );
      const gameId = await scheduled();
      await asBoard()
        .patch(`${under(organizationA, 'venues')}/${fixture.venueId}`)
        .send({ active: false })
        .expect(200);

      const moved = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON });
      const teams = await edit(gameId, { revision: 1, awayEntryId: third, reason: REASON });

      expect(moved.status).toBe(409);
      expect(moved.body).toStrictEqual({ code: 'VENUE_INACTIVE' });
      expect(teams.status).toBe(200);
      expect(teams.body).toMatchObject({ away: { entryId: third } });
    });

    it("answers 403 FORBIDDEN to the board of another league and to a user of no league on this league's route", async () => {
      const gameId = await scheduled();
      const body = { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON };

      const ofB = await edit(gameId, body, boardOfBToken);
      const outsider = await edit(gameId, body, outsiderToken);

      expect(ofB.status).toBe(403);
      expect(outsider.status).toBe(403);
      expectErrorBody(ofB.body as unknown, 'FORBIDDEN');
      expect((await gameModel.findById(gameId).lean().exec())?.revision).toBe(1);
    });

    it('stores the editor as the actor of every history item of the edit, the same instant for all', async () => {
      const gameId = await scheduled();
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());
      await edit(gameId, {
        revision: 1,
        startDate: '2027-03-07',
        startTime: '12:00',
        venueId: otherVenue,
        reason: REASON,
      }).expect(200);

      const stored = await gameModel.collection.findOne({ _id: new Types.ObjectId(gameId) });
      const audit = await auditLogModel.findOne({ entityId: gameId, action: 'game.updated' }).lean().exec();

      const history = (stored?.changeHistory ?? []) as { actorId: Types.ObjectId; at: Date }[];
      expect(history).toHaveLength(2);
      expect(history.map(({ actorId }) => actorId.toHexString())).toEqual([
        audit?.actorId?.toHexString(),
        audit?.actorId?.toHexString(),
      ]);
      expect(history[0]?.at.getTime()).toBe(history[1]?.at.getTime());
    });

    it('lets one of two concurrent edits from the same revision win; the other gets 409 and audits nothing', async () => {
      const gameId = await scheduled();

      const responses = await Promise.all([
        edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON }),
        edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '14:00', reason: REASON }),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(responses.find(({ status }) => status === 409)?.body).toStrictEqual({ code: 'GAME_REVISION_CONFLICT' });
      const stored = await gameModel.findById(gameId).lean().exec();
      expect(stored?.revision).toBe(2);
      expect(stored?.changeHistory).toHaveLength(1);
      expect(await auditLogModel.countDocuments({ entityId: gameId, action: 'game.updated' }).exec()).toBe(1);
    });

    it('answers 409 GAME_REVISION_CONFLICT to a stale edit that changes nothing, writing nothing', async () => {
      const gameId = await scheduled();
      await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON }).expect(200);

      const response = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_REVISION_CONFLICT' });
      expect(await auditLogModel.countDocuments({ entityId: gameId, action: 'game.updated' }).exec()).toBe(1);
    });

    it('moves a postponed game onto a busy team time and venue slot: it holds no slot', async () => {
      await scheduled();
      const postponed = await scheduled(gameBody({ startTime: '14:00' }));
      await setStoredStatus(postponed, 'postponed');

      const response = await edit(postponed, {
        revision: 1,
        startDate: '2027-03-07',
        startTime: '10:30',
        reason: REASON,
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ status: 'postponed', startTime: '10:30', revision: 2 });
    });

    it('answers 409 VENUE_INACTIVE for a move to a deactivated venue and writes nothing', async () => {
      const gameId = await scheduled();
      const inactive = await createIn(organizationA, boardToken, 'venues', buildVenueInput());
      await asBoard()
        .patch(`${under(organizationA, 'venues')}/${inactive}`)
        .send({ active: false })
        .expect(200);

      const response = await edit(gameId, { revision: 1, venueId: inactive, reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'VENUE_INACTIVE' });
      expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({ revision: 1, changeHistory: [] });
    });

    it("answers 404 VENUE_NOT_FOUND for a move to another league's venue", async () => {
      const gameId = await scheduled();
      const venueOfB = await createIn(organizationB, boardOfBToken, 'venues', buildVenueInput());

      const response = await edit(gameId, { revision: 1, venueId: venueOfB, reason: REASON });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'VENUE_NOT_FOUND' });
    });

    it('answers 404 TEAM_ENTRY_NOT_FOUND for a side from another tournament of the league', async () => {
      const gameId = await scheduled();
      const other = await createFixture();

      const response = await edit(gameId, { revision: 1, homeEntryId: other.homeEntryId, reason: REASON });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'TEAM_ENTRY_NOT_FOUND' });
    });

    it('answers 400 GAME_DATE_OUTSIDE_TOURNAMENT for a new date after the tournament', async () => {
      const gameId = await scheduled();

      const response = await edit(gameId, { revision: 1, startDate: '2027-08-01', startTime: '10:00', reason: REASON });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'GAME_DATE_OUTSIDE_TOURNAMENT' });
    });

    it('never writes the reason text to the logs, on a success or on a conflict', async () => {
      const gameId = await scheduled();
      const reason = 'Fake reason marker: muddy outfield';
      logLines.length = 0;

      const ok = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason });
      const stale = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '14:00', reason });
      await flushLogs();

      expect([ok.status, stale.status]).toEqual([200, 409]);
      expect(logLines.join('\n')).toContain('/games/');
      expect(logLines.join('\n')).not.toContain('muddy outfield');
    });
  });
  describe('PATCH status', () => {
    const REASON = 'Fake reason: rain';
    const NEXT_SUNDAY = { startDate: '2027-03-14', startTime: '10:00' };

    async function scheduled(body: Record<string, unknown> = gameBody()): Promise<string> {
      return idOf((await schedule(body).expect(201)).body as unknown);
    }

    function changeStatus(
      gameId: string,
      body: Record<string, unknown>,
      token = boardToken,
      target = route,
    ): request.Test {
      return client(token).patch(`${target}/${gameId}/status`).send(body);
    }

    async function postponed(): Promise<string> {
      const gameId = await scheduled();
      await changeStatus(gameId, { revision: 1, status: 'postponed', reason: REASON }).expect(200);
      return gameId;
    }

    it('postpones a game keeping its start, with a status history item, and audits the target status only', async () => {
      const gameId = await scheduled();

      const response = await changeStatus(gameId, { revision: 1, status: 'postponed', reason: ` ${REASON} ` });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        status: 'postponed',
        revision: 2,
        startsAt: '2027-03-07T16:00:00.000Z',
        changeHistory: [
          { at: expect.stringMatching(ISO_DATE), field: 'status', from: 'scheduled', to: 'postponed', reason: REASON },
        ],
      });
      expect(JSON.stringify(response.body)).not.toContain('actorId');
      const entries = await auditLogModel
        .find({ entityId: gameId, action: 'game.statusChanged' })
        .lean<Record<string, unknown>[]>()
        .exec();
      expect(entries).toEqual([expect.objectContaining({ changedFields: ['status'], reason: 'postponed' })]);
      expect(JSON.stringify(entries)).not.toContain('Fake reason');
    });

    it('frees the slot of a postponed game', async () => {
      await postponed();

      const response = await schedule();

      expect(response.status).toBe(201);
    });

    it('reschedules a postponed game at a new start and venue, which then holds the new slot', async () => {
      const gameId = await postponed();
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());

      const response = await changeStatus(gameId, {
        revision: 2,
        status: 'scheduled',
        ...NEXT_SUNDAY,
        venueId: otherVenue,
        reason: 'Fake reason: new date agreed',
      });
      const clash = await schedule(gameBody({ ...NEXT_SUNDAY, venueId: otherVenue }));

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        status: 'scheduled',
        revision: 3,
        startDate: '2027-03-14',
        startTime: '10:00',
        venue: { id: otherVenue },
      });
      const history = (response.body as { changeHistory: { field: string; reason: string }[] }).changeHistory;
      expect(history.map(({ field }) => field)).toEqual(['status', 'status', 'startsAt', 'venueId']);
      expect(clash.status).toBe(409);
      expect(clash.body).toMatchObject({ code: 'GAME_TEAM_BUSY', details: { gameId } });
    });

    it('keeps the venue of a rescheduled game when none is sent', async () => {
      const gameId = await postponed();

      const response = await changeStatus(gameId, { revision: 2, status: 'scheduled', ...NEXT_SUNDAY, reason: REASON });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ venue: { id: fixture.venueId } });
    });

    it.each(['scheduled', 'postponed'] as const)('cancels a %s game, after which no status changes', async (from) => {
      const gameId = from === 'scheduled' ? await scheduled() : await postponed();
      const revision = from === 'scheduled' ? 1 : 2;

      const cancelled = await changeStatus(gameId, { revision, status: 'cancelled', reason: REASON });
      const back = await changeStatus(gameId, { revision: revision + 1, status: 'postponed', reason: REASON });

      expect(cancelled.status).toBe(200);
      expect(cancelled.body).toMatchObject({ status: 'cancelled' });
      expect(back.status).toBe(409);
      expect(back.body).toStrictEqual({ code: 'GAME_STATUS_TRANSITION_INVALID' });
    });

    it.each([
      ['a scheduled game to scheduled', 'scheduled', { status: 'scheduled', ...NEXT_SUNDAY }],
      ['a postponed game to postponed', 'postponed', { status: 'postponed' }],
    ] as const)('answers 409 GAME_STATUS_TRANSITION_INVALID for %s', async (_case, from, body) => {
      const gameId = from === 'scheduled' ? await scheduled() : await postponed();

      const response = await changeStatus(gameId, { revision: from === 'scheduled' ? 1 : 2, ...body, reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_STATUS_TRANSITION_INVALID' });
    });

    it('answers 400 GAME_REASON_REQUIRED without a reason or with only spaces, writing nothing', async () => {
      const gameId = await scheduled();

      const missing = await changeStatus(gameId, { revision: 1, status: 'cancelled' });
      const blank = await changeStatus(gameId, { revision: 1, status: 'cancelled', reason: '  ' });

      expect(missing.status).toBe(400);
      expect(missing.body).toStrictEqual({ code: 'GAME_REASON_REQUIRED' });
      expect(blank.body).toStrictEqual({ code: 'GAME_REASON_REQUIRED' });
      expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({ status: 'scheduled', revision: 1 });
    });

    it.each([
      ['a reschedule without a start', { status: 'scheduled' }, ['startDate', 'startTime'], 'isDefined'],
      ['a reschedule with only a date', { status: 'scheduled', startDate: '2027-03-14' }, ['startTime'], 'isDefined'],
      [
        'a postponement with a date',
        { status: 'postponed', startDate: '2027-03-14', startTime: '10:00' },
        ['startDate', 'startTime'],
        'rescheduleOnly',
      ],
      ['a cancellation with a venue', { status: 'cancelled', venueId: MISSING_ID }, ['venueId'], 'rescheduleOnly'],
      ['an unknown status', { status: 'finished' }, ['status'], 'isIn'],
      ['a reason of 301 characters', { status: 'cancelled', reason: 'x'.repeat(301) }, ['reason'], 'maxLength'],
    ])('answers 400 VALIDATION_FAILED for %s', async (_case, body, fields, constraint) => {
      const gameId = await scheduled();

      const response = await changeStatus(gameId, { revision: 1, reason: REASON, ...body });

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      expect(response.body).toMatchObject({
        details: {
          fields: expect.arrayContaining(
            fields.map((field) => ({ field, constraints: expect.arrayContaining([constraint]) })),
          ) as unknown,
        },
      });
    });

    it('answers 401 without a token', async () => {
      const gameId = await scheduled();

      const response = await request(app.getHttpServer())
        .patch(`${route}/${gameId}/status`)
        .send({ revision: 1, status: 'cancelled', reason: REASON });

      expect(response.status).toBe(401);
    });

    it.each([
      ['scorer', (): string => scorerToken],
      ['manager', (): string => managerToken],
    ])('answers 403 FORBIDDEN to a %s', async (_role, token) => {
      const gameId = await scheduled();

      const response = await changeStatus(gameId, { revision: 1, status: 'cancelled', reason: REASON }, token());

      expect(response.status).toBe(403);
      expectErrorBody(response.body as unknown, 'FORBIDDEN');
    });

    it("answers 404 GAME_NOT_FOUND for another league's game through this league's route", async () => {
      const ofB = await createFixture(organizationB, boardOfBToken);
      const gameOfB = idOf(
        (await schedule(gameBody({}, ofB), gamesOf(organizationB, ofB.tournamentId), boardOfBToken).expect(201))
          .body as unknown,
      );

      const response = await changeStatus(gameOfB, { revision: 1, status: 'cancelled', reason: REASON });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'GAME_NOT_FOUND' });
    });

    it('answers 409 GAME_REVISION_CONFLICT for an older revision', async () => {
      const gameId = await postponed();

      const response = await changeStatus(gameId, { revision: 1, status: 'cancelled', reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_REVISION_CONFLICT' });
    });

    it('answers 409 GAME_TEAM_BUSY for a reschedule next to another game of a team', async () => {
      const gameId = await postponed();
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());
      const other = await scheduled(gameBody({ ...NEXT_SUNDAY, startTime: '11:00', venueId: otherVenue }));

      const response = await changeStatus(gameId, { revision: 2, status: 'scheduled', ...NEXT_SUNDAY, reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({
        code: 'GAME_TEAM_BUSY',
        details: { gameId: other, tournamentId: fixture.tournamentId },
      });
    });

    it('answers 409 GAME_VENUE_BUSY for a reschedule into the venue of a game of another tournament', async () => {
      const gameId = await postponed();
      const other = await createFixture();
      const clash = idOf(
        (
          await schedule(
            gameBody({ ...NEXT_SUNDAY, venueId: fixture.venueId }, other),
            gamesOf(organizationA, other.tournamentId),
          ).expect(201)
        ).body as unknown,
      );

      const response = await changeStatus(gameId, { revision: 2, status: 'scheduled', ...NEXT_SUNDAY, reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({
        code: 'GAME_VENUE_BUSY',
        details: { gameId: clash, tournamentId: other.tournamentId },
      });
    });

    it('answers 409 VENUE_INACTIVE for a reschedule at a deactivated venue', async () => {
      const gameId = await postponed();
      await asBoard()
        .patch(`${under(organizationA, 'venues')}/${fixture.venueId}`)
        .send({ active: false })
        .expect(200);

      const response = await changeStatus(gameId, { revision: 2, status: 'scheduled', ...NEXT_SUNDAY, reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'VENUE_INACTIVE' });
    });

    it('answers 400 GAME_DATE_OUTSIDE_TOURNAMENT for a reschedule after the tournament', async () => {
      const gameId = await postponed();

      const response = await changeStatus(gameId, {
        revision: 2,
        status: 'scheduled',
        startDate: '2027-08-01',
        startTime: '10:00',
        reason: REASON,
      });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'GAME_DATE_OUTSIDE_TOURNAMENT' });
    });

    it('answers 409 TOURNAMENT_CLOSED once the tournament is cancelled', async () => {
      const gameId = await scheduled();
      await asBoard()
        .patch(`${under(organizationA, 'tournaments')}/${fixture.tournamentId}/status`)
        .send({ status: 'cancelled' })
        .expect(200);

      const response = await changeStatus(gameId, { revision: 1, status: 'postponed', reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_CLOSED' });
    });

    it.each([
      ['scheduled', { status: 'scheduled', ...NEXT_SUNDAY }],
      ['cancelled', { status: 'cancelled' }],
    ] as const)('answers 409 GAME_STATUS_TRANSITION_INVALID for a cancelled game to %s', async (_target, body) => {
      const gameId = await scheduled();
      await changeStatus(gameId, { revision: 1, status: 'cancelled', reason: REASON }).expect(200);

      const response = await changeStatus(gameId, { revision: 2, ...body, reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_STATUS_TRANSITION_INVALID' });
      expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({ status: 'cancelled', revision: 2 });
    });

    it("answers 403 FORBIDDEN to the board of another league and to a user of no league on this league's route", async () => {
      const gameId = await scheduled();
      const body = { revision: 1, status: 'cancelled', reason: REASON };

      const ofB = await changeStatus(gameId, body, boardOfBToken);
      const outsider = await changeStatus(gameId, body, outsiderToken);

      expect(ofB.status).toBe(403);
      expect(outsider.status).toBe(403);
      expectErrorBody(ofB.body as unknown, 'FORBIDDEN');
      expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({ status: 'scheduled', revision: 1 });
    });

    it('answers 400 VALIDATION_FAILED for a null reason', async () => {
      const gameId = await scheduled();

      const response = await changeStatus(gameId, { revision: 1, status: 'cancelled', reason: null });

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('reschedules a postponed game back to its old start and venue while they are free, with only a status item', async () => {
      const gameId = await postponed();

      const response = await changeStatus(gameId, {
        revision: 2,
        status: 'scheduled',
        startDate: '2027-03-07',
        startTime: '10:00',
        reason: REASON,
      });

      expect(response.status).toBe(200);
      const history = (response.body as { changeHistory: { field: string; to: string }[] }).changeHistory;
      expect(history.map(({ field, to }) => `${field}:${to}`)).toEqual(['status:postponed', 'status:scheduled']);
    });

    it('answers 409 GAME_VENUE_BUSY for a reschedule back to its old slot when another game took it meanwhile', async () => {
      const gameId = await postponed();
      const other = await createFixture();
      const taker = idOf(
        (
          await schedule(
            gameBody({ venueId: fixture.venueId }, other),
            gamesOf(organizationA, other.tournamentId),
          ).expect(201)
        ).body as unknown,
      );

      const response = await changeStatus(gameId, {
        revision: 2,
        status: 'scheduled',
        startDate: '2027-03-07',
        startTime: '10:00',
        reason: REASON,
      });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({
        code: 'GAME_VENUE_BUSY',
        details: { gameId: taker, tournamentId: other.tournamentId },
      });
      expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({ status: 'postponed', revision: 2 });
    });

    it("answers 404 VENUE_NOT_FOUND for a reschedule at another league's venue", async () => {
      const gameId = await postponed();
      const venueOfB = await createIn(organizationB, boardOfBToken, 'venues', buildVenueInput());

      const response = await changeStatus(gameId, {
        revision: 2,
        status: 'scheduled',
        ...NEXT_SUNDAY,
        venueId: venueOfB,
        reason: REASON,
      });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'VENUE_NOT_FOUND' });
    });

    it('stores one instant, reason and actor on every item of a reschedule, never returns the actor, and audits field names only', async () => {
      const gameId = await postponed();
      const otherVenue = await createIn(organizationA, boardToken, 'venues', buildVenueInput());

      const response = await changeStatus(gameId, {
        revision: 2,
        status: 'scheduled',
        ...NEXT_SUNDAY,
        venueId: otherVenue,
        reason: 'Fake reason: field ready',
      });

      expect(response.status).toBe(200);
      expect(JSON.stringify(response.body)).not.toContain('actorId');
      const stored = await gameModel.collection.findOne({ _id: new Types.ObjectId(gameId) });
      const items = ((stored?.changeHistory ?? []) as { at: Date; reason: string; actorId: Types.ObjectId }[]).slice(1);
      expect(items).toHaveLength(3);
      expect(new Set(items.map(({ at }) => at.getTime())).size).toBe(1);
      expect(new Set(items.map(({ reason }) => reason))).toEqual(new Set(['Fake reason: field ready']));
      expect(new Set(items.map(({ actorId }) => actorId.toHexString())).size).toBe(1);
      const audit = await auditLogModel
        .find({ entityId: gameId, action: 'game.statusChanged' })
        .sort({ _id: 1 })
        .lean<Record<string, unknown>[]>()
        .exec();
      expect(audit[1]).toMatchObject({ changedFields: ['status', 'startsAt', 'venueId'], reason: 'scheduled' });
      expect(JSON.stringify(audit)).not.toContain('Fake reason');
    });

    it('rejects a status sent to the edit route with 400 VALIDATION_FAILED, writing nothing', async () => {
      const gameId = await scheduled();

      const response = await asBoard()
        .patch(`${route}/${gameId}`)
        .send({ revision: 1, status: 'cancelled', reason: REASON });

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({ status: 'scheduled', revision: 1 });
    });

    it('lets one of a concurrent status change and edit from the same revision win; the other gets 409', async () => {
      const gameId = await scheduled();

      const responses = await Promise.all([
        changeStatus(gameId, { revision: 1, status: 'postponed', reason: REASON }),
        asBoard()
          .patch(`${route}/${gameId}`)
          .send({ revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON }),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(responses.find(({ status }) => status === 409)?.body).toStrictEqual({ code: 'GAME_REVISION_CONFLICT' });
      const stored = await gameModel.findById(gameId).lean().exec();
      expect(stored?.revision).toBe(2);
      expect(stored?.changeHistory).toHaveLength(1);
    });

    it('lets a super admin change a status, and answers 404 ORGANIZATION_NOT_FOUND for a missing league', async () => {
      const gameId = await scheduled();
      const body = { revision: 1, status: 'postponed', reason: REASON };

      const changed = await changeStatus(gameId, body, superAdminToken);
      const missing = await changeStatus(gameId, body, superAdminToken, gamesOf(MISSING_ID, fixture.tournamentId));

      expect(changed.status).toBe(200);
      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'ORGANIZATION_NOT_FOUND' });
    });
  });

  describe('result lock', () => {
    const REASON = 'Fake reason: field maintenance';

    /** Schedules the default game, then stores it with `status` as the result flow would (the schema validates it). */
    async function storedAs(status: 'submitted' | 'returned' | 'published', body = gameBody()): Promise<string> {
      const gameId = idOf((await schedule(body).expect(201)).body as unknown);
      await gameModel.updateOne({ _id: gameId }, { $set: { status } }, { runValidators: true }).exec();
      return gameId;
    }

    it.each(['submitted', 'returned', 'published'] as const)(
      'answers 409 GAME_RESULT_LOCKED to an edit of a %s game, changing nothing',
      async (status) => {
        const gameId = await storedAs(status);

        const response = await asBoard()
          .patch(`${route}/${gameId}`)
          .send({ revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON });

        expect(response.status).toBe(409);
        expect(response.body).toStrictEqual({ code: 'GAME_RESULT_LOCKED' });
        expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({
          status,
          revision: 1,
          startsAt: new Date('2027-03-07T16:00:00.000Z'),
        });
      },
    );

    it.each([
      ['umpires', { umpireIds: [] }],
      ['scorer', { scorerId: null }],
    ])('answers 409 GAME_RESULT_LOCKED to a change of the %s of a submitted game', async (_name, change) => {
      const gameId = await storedAs('submitted');

      const response = await asBoard()
        .patch(`${route}/${gameId}`)
        .send({ revision: 1, ...change });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_RESULT_LOCKED' });
    });

    it.each(['submitted', 'published'] as const)(
      'answers 409 GAME_RESULT_LOCKED to a status change of a %s game',
      async (status) => {
        const gameId = await storedAs(status);

        const response = await asBoard()
          .patch(`${route}/${gameId}/status`)
          .send({ revision: 1, status: 'cancelled', reason: REASON });

        expect(response.status).toBe(409);
        expect(response.body).toStrictEqual({ code: 'GAME_RESULT_LOCKED' });
      },
    );

    it.each(['submitted', 'returned', 'published'] as const)(
      'answers 409 GAME_STATUS_TRANSITION_INVALID to %s as the target of a status change',
      async (status) => {
        const gameId = idOf((await schedule().expect(201)).body as unknown);

        const response = await asBoard()
          .patch(`${route}/${gameId}/status`)
          .send({ revision: 1, status, reason: REASON });

        expect(response.status).toBe(409);
        expect(response.body).toStrictEqual({ code: 'GAME_STATUS_TRANSITION_INVALID' });
      },
    );

    it('lists a game in each result status with its status, also by status', async () => {
      const submitted = await storedAs('submitted');
      const published = await storedAs('published', gameBody({ startDate: '2027-03-14' }));

      const all = await asBoard().get(route).expect(200);
      const onlyPublished = await asBoard().get(route).query({ status: 'published' }).expect(200);

      expect(itemsOf(all.body as unknown).map(({ id, status }) => ({ id, status }))).toEqual([
        { id: submitted, status: 'submitted' },
        { id: published, status: 'published' },
      ]);
      expect(itemsOf(onlyPublished.body as unknown).map(({ id }) => id)).toEqual([published]);
    });

    it('lets a new game take the slot of a game whose result is in review', async () => {
      await storedAs('submitted');

      const response = await schedule();

      expect(response.status).toBe(201);
    });

    it('answers 409 GAME_RESULT_LOCKED to a status change of a returned game', async () => {
      const gameId = await storedAs('returned');

      const response = await asBoard()
        .patch(`${route}/${gameId}/status`)
        .send({ revision: 1, status: 'postponed', reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'GAME_RESULT_LOCKED' });
      expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({ status: 'returned', revision: 1 });
    });

    it('answers 409 GAME_REVISION_CONFLICT before GAME_RESULT_LOCKED on both routes for a stale revision', async () => {
      const gameId = await storedAs('published');

      const edit = await asBoard()
        .patch(`${route}/${gameId}`)
        .send({ revision: 2, startDate: '2027-03-07', startTime: '12:00', reason: REASON });
      const status = await asBoard()
        .patch(`${route}/${gameId}/status`)
        .send({ revision: 2, status: 'cancelled', reason: REASON });

      expect(edit.status).toBe(409);
      expect(edit.body).toStrictEqual({ code: 'GAME_REVISION_CONFLICT' });
      expect(status.status).toBe(409);
      expect(status.body).toStrictEqual({ code: 'GAME_REVISION_CONFLICT' });
    });

    it("answers 403 FORBIDDEN to the board of another league on a locked game of this league's route", async () => {
      const gameId = await storedAs('submitted');

      const edit = await client(boardOfBToken).patch(`${route}/${gameId}`).send({ revision: 1, scorerId: null });
      const status = await client(boardOfBToken)
        .patch(`${route}/${gameId}/status`)
        .send({ revision: 1, status: 'cancelled', reason: REASON });

      expect(edit.status).toBe(403);
      expect(status.status).toBe(403);
      expectErrorBody(edit.body as unknown, 'FORBIDDEN');
    });

    it("answers 404 GAME_NOT_FOUND for another league's locked game through this league's route", async () => {
      const ofB = await createFixture(organizationB, boardOfBToken);
      const gameOfB = idOf(
        (await schedule(gameBody({}, ofB), gamesOf(organizationB, ofB.tournamentId), boardOfBToken).expect(201))
          .body as unknown,
      );
      await gameModel.updateOne({ _id: gameOfB }, { $set: { status: 'submitted' } }).exec();

      const response = await asBoard()
        .patch(`${route}/${gameOfB}/status`)
        .send({ revision: 1, status: 'cancelled', reason: REASON });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'GAME_NOT_FOUND' });
    });

    it('lets a new game take the umpire of a game whose result is in review at the same time', async () => {
      const umpireId = await createIn(organizationA, boardToken, 'umpires', buildUmpireInput());
      await storedAs('published', gameBody({ umpireIds: [umpireId] }));
      const other = await createFixture();

      const response = await schedule(
        gameBody({ umpireIds: [umpireId] }, other),
        gamesOf(organizationA, other.tournamentId),
      );

      expect(response.status).toBe(201);
    });
  });

  describe('umpires', () => {
    const REASON = 'Fake reason: rain';

    async function umpire(organizationId = organizationA, token = boardToken): Promise<string> {
      return createIn(organizationId, token, 'umpires', buildUmpireInput());
    }

    async function deactivate(umpireId: string): Promise<void> {
      await asBoard()
        .patch(`${under(organizationA, 'umpires')}/${umpireId}`)
        .send({ active: false })
        .expect(200);
    }

    async function scheduled(body: Record<string, unknown> = gameBody(), target = route): Promise<string> {
      return idOf((await schedule(body, target).expect(201)).body as unknown);
    }

    function edit(gameId: string, body: Record<string, unknown>): request.Test {
      return asBoard().patch(`${route}/${gameId}`).send(body);
    }

    /** Another tournament of the league, its games route, and a body for it at `startTime`. */
    async function otherTournament(): Promise<{
      readonly tournamentId: string;
      readonly route: string;
      readonly body: (time: string) => Record<string, unknown>;
    }> {
      const other = await createFixture();
      return {
        tournamentId: other.tournamentId,
        route: gamesOf(organizationA, other.tournamentId),
        body: (startTime) => gameBody({ startTime }, other),
      };
    }

    it('answers 201 with the umpires and their names in the order sent, ids stored in lowercase', async () => {
      const first = await umpire();
      const second = await umpire();

      const response = await schedule(gameBody({ umpireIds: [second.toUpperCase(), first] }));

      expect(response.status).toBe(201);
      expect((response.body as Record<string, unknown>).umpires).toStrictEqual([
        { id: second, name: expect.any(String) },
        { id: first, name: expect.any(String) },
      ]);
      const stored = await gameModel.collection.findOne({ _id: new Types.ObjectId(idOf(response.body as unknown)) });
      expect((stored?.umpires as Types.ObjectId[]).map((id) => id.toHexString())).toEqual([second, first]);
    });

    it('lets every member of the league read the umpire names of a game', async () => {
      const umpireId = await umpire();
      await scheduled(gameBody({ umpireIds: [umpireId] }));

      const list = await client(scorerToken).get(route).expect(200);

      expect(itemsOf(list.body as unknown)[0]?.umpires).toStrictEqual([{ id: umpireId, name: expect.any(String) }]);
    });

    it.each([
      ['five umpires', 5, false],
      ['the same umpire twice', 1, true],
    ])('answers 400 GAME_UMPIRES_INVALID for %s, storing nothing', async (_case, count, twice) => {
      const ids = await Promise.all(Array.from({ length: count }, () => umpire()));
      const umpireIds = twice ? [ids[0], ids[0]?.toUpperCase()] : ids;

      const response = await schedule(gameBody({ umpireIds }));

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'GAME_UMPIRES_INVALID' });
      expect(await gameModel.countDocuments().exec()).toBe(0);
    });

    it('answers 400 VALIDATION_FAILED on umpireIds for more than 50 items, on a new game and on an edit', async () => {
      const umpireIds = Array.from({ length: 51 }, () => new Types.ObjectId().toHexString());
      const gameId = await scheduled();

      const created = await schedule(gameBody({ umpireIds }));
      const edited = await edit(gameId, { revision: 1, umpireIds });

      expect(created.status).toBe(400);
      expectErrorBody(created.body as unknown, 'VALIDATION_FAILED');
      expect(created.body).toMatchObject({ details: { fields: [{ field: 'umpireIds' }] } });
      expect(edited.status).toBe(400);
      expectErrorBody(edited.body as unknown, 'VALIDATION_FAILED');
    });

    it.each([
      ['a value that is not an id', ['fake-umpire']],
      ['null', null],
      ['a text instead of a list', MISSING_ID],
    ])('answers 400 VALIDATION_FAILED for %s', async (_case, umpireIds) => {
      const response = await schedule(gameBody({ umpireIds }));

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it("answers 404 UMPIRE_NOT_FOUND for another league's umpire or an unknown id", async () => {
      const ofB = await umpire(organizationB, boardOfBToken);

      const other = await schedule(gameBody({ umpireIds: [ofB] }));
      const missing = await schedule(gameBody({ umpireIds: [MISSING_ID] }));

      expect(other.status).toBe(404);
      expect(other.body).toStrictEqual({ code: 'UMPIRE_NOT_FOUND' });
      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'UMPIRE_NOT_FOUND' });
    });

    it('answers 409 UMPIRE_INACTIVE for a deactivated umpire and stores nothing', async () => {
      const umpireId = await umpire();
      await deactivate(umpireId);

      const response = await schedule(gameBody({ umpireIds: [umpireId] }));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'UMPIRE_INACTIVE' });
      expect(await gameModel.countDocuments().exec()).toBe(0);
    });

    it('answers 409 GAME_UMPIRE_BUSY with the game of another tournament 30 minutes away, but allows exactly 120', async () => {
      const umpireId = await umpire();
      const other = await otherTournament();
      const taken = await scheduled({ ...other.body('10:30'), umpireIds: [umpireId] }, other.route);

      const busy = await schedule(gameBody({ umpireIds: [umpireId] }));
      const apart = await schedule(gameBody({ startTime: '12:30', umpireIds: [umpireId] }));

      expect(busy.status).toBe(409);
      expect(busy.body).toStrictEqual({
        code: 'GAME_UMPIRE_BUSY',
        details: { gameId: taken, tournamentId: other.tournamentId, umpireId },
      });
      expect(apart.status).toBe(201);
    });

    it.each(['postponed', 'cancelled'] as const)('ignores a %s game of the umpire', async (status) => {
      const umpireId = await umpire();
      const gameId = await scheduled(gameBody({ startTime: '10:30', umpireIds: [umpireId] }));
      await gameModel.updateOne({ _id: gameId }, { $set: { status } }).exec();
      const other = await otherTournament();

      const response = await schedule({ ...other.body('10:00'), umpireIds: [umpireId] }, other.route);

      expect(response.status).toBe(201);
    });

    it('changes only the umpires without a reason: 200, no history item, audited as umpires', async () => {
      const umpireId = await umpire();
      const gameId = await scheduled();

      const response = await edit(gameId, { revision: 1, umpireIds: [umpireId] });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        revision: 2,
        umpires: [{ id: umpireId, name: expect.any(String) }],
        changeHistory: [],
      });
      const audit = await auditLogModel.find({ entityId: gameId, action: 'game.updated' }).lean().exec();
      expect(audit).toEqual([expect.objectContaining({ changedFields: ['umpires'] })]);
    });

    it('keeps an umpire deactivated after it was assigned while another is added, but never adds it again', async () => {
      const kept = await umpire();
      const added = await umpire();
      const gameId = await scheduled(gameBody({ umpireIds: [kept] }));
      await deactivate(kept);

      const response = await edit(gameId, { revision: 1, umpireIds: [kept, added] });
      const elsewhere = await schedule(gameBody({ startTime: '15:00', umpireIds: [kept] }));

      expect(response.status).toBe(200);
      expect((response.body as Record<string, unknown>).umpires).toStrictEqual([
        { id: kept, name: expect.any(String) },
        { id: added, name: expect.any(String) },
      ]);
      expect(elsewhere.status).toBe(409);
      expect(elsewhere.body).toStrictEqual({ code: 'UMPIRE_INACTIVE' });
    });

    it('answers 409 GAME_UMPIRE_BUSY for an umpire added to a game next to another of the umpire', async () => {
      const umpireId = await umpire();
      const taken = await scheduled(gameBody({ startTime: '11:00', umpireIds: [umpireId] }));
      const other = await otherTournament();
      const target = await scheduled(other.body('12:00'), other.route);

      const response = await asBoard()
        .patch(`${other.route}/${target}`)
        .send({ revision: 1, umpireIds: [umpireId] });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({
        code: 'GAME_UMPIRE_BUSY',
        details: { gameId: taken, tournamentId: fixture.tournamentId, umpireId },
      });
      expect(await gameModel.findById(target).lean().exec()).toMatchObject({ revision: 1, umpires: [] });
    });

    it('answers 409 GAME_UMPIRE_BUSY when moving the start brings a kept umpire next to another of its games', async () => {
      const umpireId = await umpire();
      const other = await otherTournament();
      const taken = await scheduled({ ...other.body('14:00'), umpireIds: [umpireId] }, other.route);
      const gameId = await scheduled(gameBody({ umpireIds: [umpireId] }));

      const response = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '13:00', reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'GAME_UMPIRE_BUSY', details: { gameId: taken, umpireId } });
    });

    it('answers 409 GAME_UMPIRE_BUSY for a reschedule into a slot next to another game of its umpire', async () => {
      const umpireId = await umpire();
      const gameId = await scheduled(gameBody({ umpireIds: [umpireId] }));
      await asBoard()
        .patch(`${route}/${gameId}/status`)
        .send({ revision: 1, status: 'postponed', reason: REASON })
        .expect(200);
      const other = await otherTournament();
      const taken = await scheduled({ ...other.body('11:00'), umpireIds: [umpireId] }, other.route);

      const response = await asBoard()
        .patch(`${route}/${gameId}/status`)
        .send({ revision: 2, status: 'scheduled', startDate: '2027-03-07', startTime: '10:00', reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'GAME_UMPIRE_BUSY', details: { gameId: taken, umpireId } });
    });

    it('lets one of two concurrent games of the same umpire in two tournaments commit; the other gets 409 GAME_UMPIRE_BUSY', async () => {
      const umpireId = await umpire();
      const other = await otherTournament();

      const responses = await Promise.all([
        schedule(gameBody({ umpireIds: [umpireId] })),
        schedule({ ...other.body('11:00'), umpireIds: [umpireId] }, other.route),
      ]);

      const created = responses.find((response) => response.status === 201);
      const rejected = responses.find((response) => response.status === 409);
      expect(created).toBeDefined();
      expect(rejected?.body).toMatchObject({
        code: 'GAME_UMPIRE_BUSY',
        details: { gameId: idOf(created?.body as unknown), umpireId },
      });
      expect(await gameModel.countDocuments().exec()).toBe(1);
    });

    it('moves the start of a game whose umpire was deactivated, without clashing with the game itself', async () => {
      const umpireId = await umpire();
      const gameId = await scheduled(gameBody({ umpireIds: [umpireId] }));
      await deactivate(umpireId);

      const response = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '10:30', reason: REASON });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        startTime: '10:30',
        umpires: [{ id: umpireId, name: expect.any(String) }],
      });
    });

    it('reschedules a postponed game whose umpire was deactivated, keeping the umpire', async () => {
      const umpireId = await umpire();
      const gameId = await scheduled(gameBody({ umpireIds: [umpireId] }));
      await asBoard()
        .patch(`${route}/${gameId}/status`)
        .send({ revision: 1, status: 'postponed', reason: REASON })
        .expect(200);
      await deactivate(umpireId);

      const response = await asBoard()
        .patch(`${route}/${gameId}/status`)
        .send({ revision: 2, status: 'scheduled', startDate: '2027-03-08', startTime: '10:00', reason: REASON });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ status: 'scheduled', umpires: [{ id: umpireId }] });
    });

    it('allows a kept umpire whose game moves to exactly 120 minutes from another of its games', async () => {
      const umpireId = await umpire();
      const other = await otherTournament();
      await scheduled({ ...other.body('14:00'), umpireIds: [umpireId] }, other.route);
      const gameId = await scheduled(gameBody({ umpireIds: [umpireId] }));

      const response = await edit(gameId, { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON });

      expect(response.status).toBe(200);
    });

    it("answers 404 UMPIRE_NOT_FOUND when an edit adds another league's umpire, writing nothing", async () => {
      const ofB = await umpire(organizationB, boardOfBToken);
      const gameId = await scheduled();

      const response = await edit(gameId, { revision: 1, umpireIds: [ofB] });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'UMPIRE_NOT_FOUND' });
      expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({ revision: 1, umpires: [] });
    });

    it('answers 400 GAME_UMPIRES_INVALID for an edit with five umpires, writing nothing', async () => {
      const ids = await Promise.all(Array.from({ length: 5 }, () => umpire()));
      const gameId = await scheduled();

      const response = await edit(gameId, { revision: 1, umpireIds: ids });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'GAME_UMPIRES_INVALID' });
      expect(await gameModel.findById(gameId).lean().exec()).toMatchObject({ revision: 1, umpires: [] });
    });

    it('removes every umpire with an empty list, audited as umpires', async () => {
      const umpireId = await umpire();
      const gameId = await scheduled(gameBody({ umpireIds: [umpireId] }));

      const response = await edit(gameId, { revision: 1, umpireIds: [] });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ revision: 2, umpires: [], changeHistory: [] });
      const audit = await auditLogModel.find({ entityId: gameId, action: 'game.updated' }).lean().exec();
      expect(audit).toEqual([expect.objectContaining({ changedFields: ['umpires'] })]);
    });

    it('lets one of two concurrent edits that add the same umpire to nearby games commit; the other gets 409', async () => {
      const umpireId = await umpire();
      const other = await otherTournament();
      const first = await scheduled();
      const second = await scheduled(other.body('11:00'), other.route);

      const responses = await Promise.all([
        edit(first, { revision: 1, umpireIds: [umpireId] }),
        asBoard()
          .patch(`${other.route}/${second}`)
          .send({ revision: 1, umpireIds: [umpireId] }),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(responses.find(({ status }) => status === 409)?.body).toMatchObject({ code: 'GAME_UMPIRE_BUSY' });
      expect(await gameModel.countDocuments({ umpires: new Types.ObjectId(umpireId) }).exec()).toBe(1);
    });
  });

  describe('scorers', () => {
    const SCORERS = (organizationId: string): string => `/api/organizations/${organizationId}/scorers`;

    /** A new account with a scorer membership of `organizationId`: its id and token. */
    async function scorerAccount(
      organizationId = organizationA,
      overrides: Parameters<typeof buildUserInput>[0] = {},
    ): Promise<{ readonly id: string; readonly token: string }> {
      const user = await users.create(buildUserInput(overrides));
      await organizations.addMembership(organizationId, { userId: user.id, role: LEAGUE_ROLES.SCORER }, SYSTEM_CONTEXT);
      return { id: user.id, token: await tokenFor(user) };
    }

    async function removeMemberships(userId: string): Promise<void> {
      for (const membership of await organizations.findMembershipsOfUser(userId)) {
        await organizations.removeMembership(membership.organizationId, membership.id, SYSTEM_CONTEXT);
      }
    }

    async function scheduled(body: Record<string, unknown> = gameBody()): Promise<string> {
      return idOf((await schedule(body).expect(201)).body as unknown);
    }

    function edit(gameId: string, body: Record<string, unknown>): request.Test {
      return asBoard().patch(`${route}/${gameId}`).send(body);
    }

    describe('GET …/scorers', () => {
      it('lists the active scorers of the league to the board, by name then email, with no-store and public fields only', async () => {
        const uno = await scorerAccount(organizationA, {
          email: 'scorer.uno@example.test',
          displayName: 'Fake Scorer Uno',
        });
        const inactive = await scorerAccount(organizationA, { displayName: 'Fake Scorer Inactivo' });
        await users.setStatus(inactive.id, 'inactive');
        await scorerAccount(organizationB);

        const response = await asBoard().get(SCORERS(organizationA));

        expect(response.status).toBe(200);
        expect(response.headers['cache-control']).toBe('no-store');
        const listed = response.body as Record<string, unknown>[];
        expect(listed).toContainEqual({
          userId: uno.id,
          displayName: 'Fake Scorer Uno',
          email: 'scorer.uno@example.test',
        });
        expect(listed.map(({ userId }) => userId)).not.toContain(inactive.id);
        expect(
          listed.every((item) => Object.keys(item).every((key) => ['userId', 'displayName', 'email'].includes(key))),
        ).toBe(true);
        const names = listed.map(({ displayName }) => String(displayName));
        expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));
      });

      it('leaves out a removed scorer membership and sends exactly userId and email for a nameless account', async () => {
        const removed = await scorerAccount(organizationA, { displayName: 'Fake Scorer Quitado' });
        await removeMemberships(removed.id);
        const nameless = await scorerAccount(organizationA, {
          email: 'scorer.sinnombre@example.test',
          displayName: undefined,
        });

        const response = await asBoard().get(SCORERS(organizationA)).expect(200);

        const listed = response.body as Record<string, unknown>[];
        expect(listed.map(({ userId }) => userId)).not.toContain(removed.id);
        expect(listed.find(({ userId }) => userId === nameless.id)).toStrictEqual({
          userId: nameless.id,
          email: 'scorer.sinnombre@example.test',
        });
        expect(listed.at(-1)).toStrictEqual({ userId: nameless.id, email: 'scorer.sinnombre@example.test' });
        expect(JSON.stringify(listed)).not.toMatch(/password|token|role|scope|organizationId|status|active/i);
      });

      it('lets a super admin list them, and answers 404 ORGANIZATION_NOT_FOUND for a missing league', async () => {
        const listed = await client(superAdminToken).get(SCORERS(organizationA));
        const missing = await client(superAdminToken).get(SCORERS(MISSING_ID));

        expect(listed.status).toBe(200);
        expect(missing.status).toBe(404);
        expect(missing.body).toStrictEqual({ code: 'ORGANIZATION_NOT_FOUND' });
      });

      it('answers 401 without a token', async () => {
        const response = await request(app.getHttpServer()).get(SCORERS(organizationA));

        expect(response.status).toBe(401);
      });

      it.each([
        ['a scorer', (): string => scorerToken],
        ['a manager', (): string => managerToken],
        ['the board of another league', (): string => boardOfBToken],
        ['a user of no league', (): string => outsiderToken],
      ])('answers 403 FORBIDDEN to %s', async (_who, token) => {
        const response = await client(token()).get(SCORERS(organizationA));

        expect(response.status).toBe(403);
        expectErrorBody(response.body as unknown, 'FORBIDDEN');
      });
    });

    describe('games', () => {
      it('answers 201 with the scorer for the board, and never shows it to other members', async () => {
        const scorer = await scorerAccount(organizationA, {
          email: 'scorer.dos@example.test',
          displayName: 'Fake Scorer Dos',
        });

        const created = await schedule(gameBody({ scorerId: scorer.id.toUpperCase() }));
        const gameId = idOf(created.body as unknown);
        const boardList = await asBoard().get(route).expect(200);
        const asScorer = await client(scorer.token).get(`${route}/${gameId}`).expect(200);
        const otherScorerList = await client(scorerToken).get(route).expect(200);
        const managerList = await client(managerToken).get(route).expect(200);

        expect(created.status).toBe(201);
        expect((created.body as Record<string, unknown>).scorer).toStrictEqual({
          userId: scorer.id,
          displayName: 'Fake Scorer Dos',
          email: 'scorer.dos@example.test',
        });
        expect(itemsOf(boardList.body as unknown)[0]?.scorer).toMatchObject({ userId: scorer.id });
        expect(asScorer.body).not.toHaveProperty('scorer');
        expect(itemsOf(otherScorerList.body as unknown)[0]).not.toHaveProperty('scorer');
        expect(itemsOf(managerList.body as unknown)[0]).not.toHaveProperty('scorer');
        expect(JSON.stringify(managerList.body)).not.toContain('scorer.dos@example.test');
      });

      it('shows the scorer of a single game to the board and a super admin, never to a manager or a scorer', async () => {
        const scorer = await scorerAccount(organizationA, { email: 'scorer.tres@example.test' });
        const gameId = await scheduled(gameBody({ scorerId: scorer.id }));

        const asBoardOne = await asBoard().get(`${route}/${gameId}`).expect(200);
        const asSuperAdminOne = await client(superAdminToken).get(`${route}/${gameId}`).expect(200);
        const asSuperAdminList = await client(superAdminToken).get(route).expect(200);
        const asManagerOne = await client(managerToken).get(`${route}/${gameId}`).expect(200);
        const asOtherScorerOne = await client(scorerToken).get(`${route}/${gameId}`).expect(200);
        const asScorerList = await client(scorer.token).get(route).expect(200);

        expect(asBoardOne.body).toMatchObject({ scorer: { userId: scorer.id, email: 'scorer.tres@example.test' } });
        expect(asSuperAdminOne.body).toMatchObject({ scorer: { userId: scorer.id } });
        expect(itemsOf(asSuperAdminList.body as unknown)[0]?.scorer).toMatchObject({ userId: scorer.id });
        for (const hidden of [asManagerOne.body, asOtherScorerOne.body, ...itemsOf(asScorerList.body as unknown)]) {
          expect(hidden).not.toHaveProperty('scorer');
          expect(JSON.stringify(hidden)).not.toContain(scorer.id);
          expect(JSON.stringify(hidden)).not.toContain('scorer.tres@example.test');
        }
      });

      it('shows the scorer to a super admin in the answers of its own create and edit', async () => {
        const scorer = await scorerAccount();
        const fresh = await scorerAccount();

        const created = await schedule(gameBody({ scorerId: scorer.id }), route, superAdminToken);
        const edited = await client(superAdminToken)
          .patch(`${route}/${idOf(created.body as unknown)}`)
          .send({ revision: 1, scorerId: fresh.id });

        expect(created.status).toBe(201);
        expect(created.body).toMatchObject({ scorer: { userId: scorer.id } });
        expect(edited.status).toBe(200);
        expect(edited.body).toMatchObject({ scorer: { userId: fresh.id } });
      });

      it.each([
        ['the board', (): string => boardToken],
        ['a super admin', (): string => superAdminToken],
      ])('shows the scorer to %s in the answer of a status change', async (_who, token) => {
        const scorer = await scorerAccount();
        const gameId = await scheduled(gameBody({ scorerId: scorer.id }));

        const changed = await client(token())
          .patch(`${route}/${gameId}/status`)
          .send({ revision: 1, status: 'postponed', reason: 'Fake reason: rain' });

        expect(changed.status).toBe(200);
        expect(changed.body).toMatchObject({ status: 'postponed', scorer: { userId: scorer.id } });
      });

      it('lists umpires and scorerId in game.created, and keeps their ids and the email out of the audit log and the request logs', async () => {
        const scorer = await scorerAccount(organizationA, { email: 'scorer.cuatro@example.test' });
        const umpireId = await createIn(organizationA, boardToken, 'umpires', buildUmpireInput());
        logLines.length = 0;

        const gameId = await scheduled(gameBody({ umpireIds: [umpireId], scorerId: scorer.id }));
        await edit(gameId, { revision: 1, scorerId: null }).expect(200);
        await edit(gameId, { revision: 2, scorerId: scorer.id }).expect(200);
        await flushLogs();

        const audit = await auditLogModel
          .find({ entityId: gameId })
          .sort({ _id: 1 })
          .lean<Record<string, unknown>[]>()
          .exec();
        expect(audit).toHaveLength(3);
        expect(audit[0]).toMatchObject({
          action: 'game.created',
          changedFields: [
            'tournamentId',
            'homeEntryId',
            'awayEntryId',
            'venueId',
            'startsAt',
            'status',
            'umpires',
            'scorerId',
          ],
        });
        const written = JSON.stringify(audit);
        expect(written).not.toContain(umpireId);
        expect(written).not.toContain(scorer.id);
        expect(written).not.toContain('scorer.cuatro@example.test');
        expect(logLines.join('\n')).toContain('/games/');
        expect(logLines.join('\n')).not.toContain('scorer.cuatro@example.test');
      });

      it('accepts a scorer whose membership has a team scope', async () => {
        const user = await users.create(buildUserInput());
        const teamId = await createIn(organizationA, boardToken, 'teams', buildTeamInput());
        await organizations.addMembership(
          organizationA,
          { userId: user.id, role: LEAGUE_ROLES.SCORER, scope: { type: 'team', id: teamId } },
          SYSTEM_CONTEXT,
        );

        const created = await schedule(gameBody({ scorerId: user.id }));

        expect(created.status).toBe(201);
        expect(created.body).toMatchObject({ scorer: { userId: user.id } });
      });

      it('sets the scorer on an edit without a reason, audits scorerId only, and removes it with null', async () => {
        const scorer = await scorerAccount();
        const gameId = await scheduled();

        const set = await edit(gameId, { revision: 1, scorerId: scorer.id });
        const removed = await edit(gameId, { revision: 2, scorerId: null });

        expect(set.status).toBe(200);
        expect(set.body).toMatchObject({ revision: 2, scorer: { userId: scorer.id }, changeHistory: [] });
        expect(removed.status).toBe(200);
        expect(removed.body).not.toHaveProperty('scorer');
        expect((await gameModel.collection.findOne({ _id: new Types.ObjectId(gameId) }))?.scorerId).toBeUndefined();
        const audit = await auditLogModel
          .find({ entityId: gameId, action: 'game.updated' })
          .sort({ _id: 1 })
          .lean<Record<string, unknown>[]>()
          .exec();
        expect(audit.map(({ changedFields }) => changedFields)).toEqual([['scorerId'], ['scorerId']]);
      });

      it.each([
        [
          'a board member without the scorer role',
          async (): Promise<string> => {
            const user = await users.create(buildUserInput());
            await organizations.addMembership(
              organizationA,
              { userId: user.id, role: LEAGUE_ROLES.BOARD },
              SYSTEM_CONTEXT,
            );
            return user.id;
          },
        ],
        ["another league's scorer", async (): Promise<string> => (await scorerAccount(organizationB)).id],
        ['an unknown user', (): Promise<string> => Promise.resolve(MISSING_ID)],
        [
          'a deactivated scorer account',
          async (): Promise<string> => {
            const scorer = await scorerAccount();
            await users.setStatus(scorer.id, 'inactive');
            return scorer.id;
          },
        ],
        [
          'a removed scorer membership',
          async (): Promise<string> => {
            const scorer = await scorerAccount();
            await removeMemberships(scorer.id);
            return scorer.id;
          },
        ],
      ])('answers 409 GAME_SCORER_INVALID for %s, on create and on edit', async (_case, scorerOf) => {
        const scorerId = await scorerOf();
        const gameId = await scheduled(gameBody({ startTime: '15:00' }));

        const created = await schedule(gameBody({ scorerId }));
        const edited = await edit(gameId, { revision: 1, scorerId });

        expect(created.status).toBe(409);
        expect(created.body).toStrictEqual({ code: 'GAME_SCORER_INVALID' });
        expect(edited.status).toBe(409);
        expect(edited.body).toStrictEqual({ code: 'GAME_SCORER_INVALID' });
        expect(await gameModel.countDocuments().exec()).toBe(1);
      });

      it('answers 400 VALIDATION_FAILED on scorerId for a value that is not an id', async () => {
        const response = await schedule(gameBody({ scorerId: 'fake-scorer' }));

        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({
          code: 'VALIDATION_FAILED',
          details: { fields: [{ field: 'scorerId' }] },
        });
      });

      it('keeps a scorer whose membership was removed later while other fields change, until the board changes it', async () => {
        const stale = await scorerAccount();
        const fresh = await scorerAccount();
        const gameId = await scheduled(gameBody({ scorerId: stale.id }));
        await removeMemberships(stale.id);

        const unchanged = await edit(gameId, { revision: 1, scorerId: stale.id, umpireIds: [] });
        const moved = await edit(gameId, {
          revision: 1,
          startDate: '2027-03-07',
          startTime: '12:00',
          reason: 'Fake reason: field maintenance',
        });
        const changed = await edit(gameId, { revision: 2, scorerId: fresh.id });
        const back = await edit(gameId, { revision: 3, scorerId: stale.id });

        expect(unchanged.status).toBe(200);
        expect(unchanged.body).toMatchObject({ revision: 1, scorer: { userId: stale.id } });
        expect(moved.status).toBe(200);
        expect(moved.body).toMatchObject({ revision: 2, scorer: { userId: stale.id } });
        expect(changed.body).toMatchObject({ revision: 3, scorer: { userId: fresh.id } });
        expect(back.status).toBe(409);
        expect(back.body).toStrictEqual({ code: 'GAME_SCORER_INVALID' });
      });

      it('answers 409 GAME_CANCELLED for a scorer change of a cancelled game', async () => {
        const scorer = await scorerAccount();
        const gameId = await scheduled();
        await gameModel.updateOne({ _id: gameId }, { $set: { status: 'cancelled' } }).exec();

        const response = await edit(gameId, { revision: 1, scorerId: scorer.id });

        expect(response.status).toBe(409);
        expect(response.body).toStrictEqual({ code: 'GAME_CANCELLED' });
      });

      it('shows the scorer in a status change response to the board', async () => {
        const scorer = await scorerAccount();
        const gameId = await scheduled(gameBody({ scorerId: scorer.id }));

        const response = await asBoard()
          .patch(`${route}/${gameId}/status`)
          .send({ revision: 1, status: 'postponed', reason: 'Fake: lluvia' });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ status: 'postponed', scorer: { userId: scorer.id } });
      });
    });
  });
});
