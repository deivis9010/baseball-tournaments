import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { MAX_PAGE_LIMIT, PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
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

const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
/** The tournaments of these tests run from March 1 to July 31 of this year. */
const SEASON_YEAR = 2027;
/** Every test sets up its tournaments, teams and venues through the API: more requests than the default limit. */
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function idOf(body: unknown): string {
  if (!isRecord(body) || typeof body.id !== 'string') throw new Error('expected a body with an id');
  return body.id;
}

function itemsOf(body: unknown): Record<string, unknown>[] {
  if (!isRecord(body) || !Array.isArray(body.items)) throw new Error('expected a page body');
  return (body.items as unknown[]).filter(isRecord);
}

function idsOf(body: unknown): unknown[] {
  return itemsOf(body).map((item) => item.id);
}

type Resource = 'tournaments' | 'seasons' | 'categories' | 'teams' | 'venues';

function under(organizationId: string, resource: Resource): string {
  return `/api/organizations/${organizationId}/${resource}`;
}

function myGamesOf(organizationId: string): string {
  return `/api/organizations/${organizationId}/my-games`;
}

/** A tournament of a league with two registered teams and a venue. */
interface Fixture {
  readonly organizationId: string;
  readonly tournamentId: string;
  readonly tournamentName: string;
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  readonly venueId: string;
}

describe('My games (e2e)', () => {
  let app: NestExpressApplication;
  let gameModel: Model<Game>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let organizationA: string;
  let organizationB: string;
  let boardToken: string;
  let boardOfBToken: string;
  let managerToken: string;
  let outsiderToken: string;
  let referencesA: TournamentReferences;
  let referencesB: TournamentReferences;
  let scorer: { readonly id: string; readonly token: string };
  let fixture: Fixture;
  let route: string;

  function get(path: string, token: string): request.Test {
    return request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token}`);
  }

  function post(path: string, token: string): request.Test {
    return request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token}`);
  }

  async function tokenFor(user: Pick<UserRecord, 'id' | 'tokenVersion'>): Promise<string> {
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    return token;
  }

  async function account(
    memberships: readonly { organizationId: string; role: string; teamId?: string }[],
    overrides: Parameters<typeof buildUserInput>[0] = {},
  ): Promise<{ readonly id: string; readonly token: string }> {
    const user = await users.create(buildUserInput(overrides));
    for (const { organizationId, role, teamId } of memberships) {
      await organizations.addMembership(
        organizationId,
        { userId: user.id, role, ...(teamId === undefined ? {} : { scope: { type: 'team', id: teamId } }) },
        SYSTEM_CONTEXT,
      );
    }
    return { id: user.id, token: await tokenFor(user) };
  }

  async function removeMemberships(userId: string): Promise<void> {
    for (const membership of await organizations.findMembershipsOfUser(userId)) {
      await organizations.removeMembership(membership.organizationId, membership.id, SYSTEM_CONTEXT);
    }
  }

  async function createIn(organizationId: string, token: string, resource: Resource, body: object): Promise<string> {
    const response = await post(under(organizationId, resource), token).send(body).expect(201);
    return idOf(response.body as unknown);
  }

  async function createReferences(organizationId: string, token: string): Promise<TournamentReferences> {
    return {
      seasonId: await createIn(organizationId, token, 'seasons', { year: SEASON_YEAR }),
      categoryId: await createIn(organizationId, token, 'categories', buildCategoryInput()),
    };
  }

  async function register(organizationId: string, token: string, tournamentId: string, teamId: string) {
    const response = await post(`${under(organizationId, 'tournaments')}/${tournamentId}/team-entries`, token)
      .send({ teamId })
      .expect(201);
    return idOf(response.body as unknown);
  }

  async function createFixture(organizationId = organizationA, token = boardToken): Promise<Fixture> {
    const references = organizationId === organizationA ? referencesA : referencesB;
    const input = buildTournamentInput(references, {}, SEASON_YEAR);
    const tournamentId = await createIn(organizationId, token, 'tournaments', input);
    const homeTeamId = await createIn(organizationId, token, 'teams', buildTeamInput());
    const awayTeamId = await createIn(organizationId, token, 'teams', buildTeamInput());
    return {
      organizationId,
      tournamentId,
      tournamentName: input.name,
      homeEntryId: await register(organizationId, token, tournamentId, homeTeamId),
      awayEntryId: await register(organizationId, token, tournamentId, awayTeamId),
      venueId: await createIn(organizationId, token, 'venues', buildVenueInput()),
    };
  }

  /** Schedules a game of `of` on `startDate` at 10:00 for `scorerId` (absent: none) and returns its id. */
  async function scheduled(
    startDate: string,
    scorerId: string | undefined,
    of: Fixture = fixture,
    token = boardToken,
  ): Promise<string> {
    const response = await post(`${under(of.organizationId, 'tournaments')}/${of.tournamentId}/games`, token)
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

  function patch(path: string, token: string): request.Test {
    return request(app.getHttpServer()).patch(path).set('Authorization', `Bearer ${token}`);
  }

  async function setTournamentStatus(of: Fixture, status: string): Promise<void> {
    await patch(`${under(of.organizationId, 'tournaments')}/${of.tournamentId}/status`, boardToken)
      .send({ status })
      .expect(200);
  }

  async function setStatus(gameId: string, status: string): Promise<void> {
    await gameModel.collection.updateOne({ _id: new Types.ObjectId(gameId) }, { $set: { status } });
  }

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED } });
    gameModel = app.get<Model<Game>>(getModelToken(Game.name));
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
    boardToken = (await account([{ organizationId: organizationA, role: LEAGUE_ROLES.BOARD }])).token;
    boardOfBToken = (await account([{ organizationId: organizationB, role: LEAGUE_ROLES.BOARD }])).token;
    outsiderToken = (await account([])).token;
    referencesA = await createReferences(organizationA, boardToken);
    referencesB = await createReferences(organizationB, boardOfBToken);
    const managedTeam = await createIn(organizationA, boardToken, 'teams', buildTeamInput());
    managerToken = (await account([{ organizationId: organizationA, role: LEAGUE_ROLES.MANAGER, teamId: managedTeam }]))
      .token;
  });

  beforeEach(async () => {
    await gameModel.deleteMany({});
    // A scorer of both leagues: a game of league B must never show in league A.
    scorer = await account([
      { organizationId: organizationA, role: LEAGUE_ROLES.SCORER },
      { organizationId: organizationB, role: LEAGUE_ROLES.SCORER },
    ]);
    fixture = await createFixture();
    route = myGamesOf(organizationA);
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('access control', () => {
    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const response = await request(app.getHttpServer()).get(route);

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it.each([
      ['a board member without the scorer role', (): string => boardToken],
      ['a manager', (): string => managerToken],
      ['a user of no league', (): string => outsiderToken],
      ['the board of another league', (): string => boardOfBToken],
    ])('answers 403 FORBIDDEN to %s', async (_case, token) => {
      const response = await get(route, token());

      expect(response.status).toBe(403);
      expectErrorBody(response.body as unknown, 'FORBIDDEN');
    });

    it('answers 403 FORBIDDEN to a scorer of another league only', async () => {
      const scorerOfB = await account([{ organizationId: organizationB, role: LEAGUE_ROLES.SCORER }]);

      const response = await get(route, scorerOfB.token);

      expect(response.status).toBe(403);
    });

    it('answers 403 FORBIDDEN once the scorer role is removed, even with games still assigned', async () => {
      await scheduled('2027-03-07', scorer.id);
      await removeMemberships(scorer.id);

      const response = await get(route, scorer.token);

      expect(response.status).toBe(403);
      expectErrorBody(response.body as unknown, 'FORBIDDEN');
    });
  });

  describe('the list', () => {
    it('lists the scorer’s scheduled, returned and submitted games of every tournament, by start, with no-store', async () => {
      const other = await createFixture();
      const later = await scheduled('2027-03-21', scorer.id);
      const returned = await scheduled('2027-03-14', scorer.id, other);
      const submitted = await scheduled('2027-03-07', scorer.id);
      const first = await scheduled('2027-03-06', scorer.id, other);
      await setStatus(returned, 'returned');
      await setStatus(submitted, 'submitted');

      const response = await get(route, scorer.token).expect(200);

      expect(response.headers['cache-control']).toBe('no-store');
      expect(idsOf(response.body as unknown)).toEqual([first, submitted, returned, later]);
      expect(itemsOf(response.body as unknown).map((item) => item.status)).toEqual([
        'scheduled',
        'submitted',
        'returned',
        'scheduled',
      ]);
      expect(response.body).toMatchObject({ total: 4, page: 1, limit: 20 });
    });

    it('sends only what the scorer needs: tournament, teams, venue, start and revision, no people', async () => {
      const gameId = await scheduled('2027-03-07', scorer.id);

      const response = await get(route, scorer.token).expect(200);

      const [item] = itemsOf(response.body as unknown);
      expect(item).toBeDefined();
      expect(Object.keys(item ?? {}).sort()).toEqual(
        [
          'away',
          'home',
          'id',
          'revision',
          'startDate',
          'startTime',
          'startsAt',
          'status',
          'tournament',
          'venue',
        ].sort(),
      );
      expect(item).toMatchObject({
        id: gameId,
        tournament: { id: fixture.tournamentId, name: fixture.tournamentName },
        status: 'scheduled',
        revision: 1,
        startsAt: '2027-03-07T16:00:00.000Z',
        startDate: '2027-03-07',
        startTime: '10:00',
        venue: { id: fixture.venueId },
        home: { entryId: fixture.homeEntryId },
        away: { entryId: fixture.awayEntryId },
      });
      expect(JSON.stringify(response.body)).not.toContain('@');
    });

    it('sends the tournament, venue and teams with their public fields only, no stored ones', async () => {
      await scheduled('2027-03-07', scorer.id);

      const response = await get(route, scorer.token).expect(200);

      const [item] = itemsOf(response.body as unknown);
      expect(item?.tournament).toStrictEqual({ id: fixture.tournamentId, name: fixture.tournamentName });
      expect(item?.venue).toStrictEqual({ id: fixture.venueId, name: expect.any(String) });
      for (const side of [item?.home, item?.away]) {
        expect(isRecord(side) ? Object.keys(side).sort() : side).toEqual(['entryId', 'team']);
        const team = isRecord(side) ? side.team : undefined;
        expect(isRecord(team) ? Object.keys(team).sort() : team).toEqual(['colors', 'id', 'name', 'slug']);
      }
    });

    it('leaves out postponed, cancelled and published games by default', async () => {
      const mine = await scheduled('2027-03-07', scorer.id);
      const postponed = await scheduled('2027-03-14', scorer.id);
      const cancelled = await scheduled('2027-03-21', scorer.id);
      const published = await scheduled('2027-03-28', scorer.id);
      await setStatus(postponed, 'postponed');
      await setStatus(cancelled, 'cancelled');
      await setStatus(published, 'published');

      const response = await get(route, scorer.token).expect(200);

      expect(idsOf(response.body as unknown)).toEqual([mine]);
    });

    it('leaves out the games of another scorer, without a scorer and of another league', async () => {
      const otherScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }]);
      const mine = await scheduled('2027-03-07', scorer.id);
      await scheduled('2027-03-14', otherScorer.id);
      await scheduled('2027-03-21', undefined);
      const fixtureOfB = await createFixture(organizationB, boardOfBToken);
      const gameOfB = await scheduled('2027-03-28', scorer.id, fixtureOfB, boardOfBToken);

      const inA = await get(route, scorer.token).expect(200);
      const inB = await get(myGamesOf(organizationB), scorer.token).expect(200);

      expect(idsOf(inA.body as unknown)).toEqual([mine]);
      expect(idsOf(inB.body as unknown)).toEqual([gameOfB]);
    });

    it('hides the games of a finished or a cancelled tournament, also a returned one, and keeps a draft one', async () => {
      const finished = await createFixture();
      const cancelled = await createFixture();
      const open = await scheduled('2027-03-07', scorer.id);
      const returned = await scheduled('2027-03-14', scorer.id, finished);
      await scheduled('2027-03-21', scorer.id, cancelled);
      await setStatus(returned, 'returned');
      await setTournamentStatus(finished, 'active');
      await setTournamentStatus(finished, 'finished');
      await setTournamentStatus(cancelled, 'cancelled');

      const response = await get(route, scorer.token).expect(200);
      const returnedOnly = await get(`${route}?status=returned`, scorer.token).expect(200);

      expect(idsOf(response.body as unknown)).toEqual([open]);
      expect(response.body).toMatchObject({ total: 1 });
      expect(idsOf(returnedOnly.body as unknown)).toEqual([]);
    });

    it('answers an empty page when every tournament of the league is closed', async () => {
      await scheduled('2027-03-07', scorer.id);
      await setTournamentStatus(fixture, 'cancelled');

      const response = await get(route, scorer.token).expect(200);

      expect(response.body).toStrictEqual({ items: [], total: 0, page: 1, limit: 20 });
    });

    it('still answers the list when the scorer index is missing (production before sync-indexes)', async () => {
      const game = await scheduled('2027-03-07', scorer.id);
      await gameModel.collection.dropIndex('leagueId_1_scorerId_1_startsAt_1__id_1');

      try {
        const response = await get(route, scorer.token);

        expect(response.status).toBe(200);
        expect(idsOf(response.body as unknown)).toEqual([game]);
        expect(response.body).toMatchObject({ total: 1 });
      } finally {
        await gameModel.syncIndexes();
      }
    });

    it('lists only the published games with ?status=published', async () => {
      await scheduled('2027-03-07', scorer.id);
      const published = await scheduled('2027-03-14', scorer.id);
      await setStatus(published, 'published');

      const response = await get(`${route}?status=published`, scorer.token).expect(200);

      expect(idsOf(response.body as unknown)).toEqual([published]);
      expect(response.body).toMatchObject({ total: 1 });
    });

    it('lists only the returned games with ?status=returned', async () => {
      await scheduled('2027-03-07', scorer.id);
      const returned = await scheduled('2027-03-14', scorer.id);
      await setStatus(returned, 'returned');

      const response = await get(`${route}?status=returned`, scorer.token).expect(200);

      expect(idsOf(response.body as unknown)).toEqual([returned]);
    });

    it('pages the list with the total of every page', async () => {
      const ids = [
        await scheduled('2027-03-07', scorer.id),
        await scheduled('2027-03-14', scorer.id),
        await scheduled('2027-03-21', scorer.id),
      ];

      const second = await get(`${route}?page=2&limit=2`, scorer.token).expect(200);

      expect(idsOf(second.body as unknown)).toEqual([ids[2]]);
      expect(second.body).toMatchObject({ total: 3, page: 2, limit: 2 });
    });

    it('answers an empty page beyond the last one, with the total', async () => {
      await scheduled('2027-03-07', scorer.id);
      await scheduled('2027-03-14', scorer.id);

      const response = await get(`${route}?page=3&limit=2`, scorer.token).expect(200);

      expect(response.body).toStrictEqual({ items: [], total: 2, page: 3, limit: 2 });
    });

    it('gives an empty page to a super admin without the scorer role, and to one whose role was removed', async () => {
      const superScorer = await account([{ organizationId: organizationA, role: LEAGUE_ROLES.SCORER }], {
        platformRoles: [PLATFORM_ROLES.SUPER_ADMIN],
      });
      await scheduled('2027-03-07', superScorer.id);
      const before = await get(route, superScorer.token).expect(200);
      await removeMemberships(superScorer.id);

      // The super admin passes the route policy in any league; the service checks the role again.
      const after = await get(route, superScorer.token).expect(200);

      expect(itemsOf(before.body as unknown)).toHaveLength(1);
      expect(after.body).toStrictEqual({ items: [], total: 0, page: 1, limit: 20 });
    });
  });

  describe('validation', () => {
    it.each(['postponed', 'cancelled', 'unknown'])('answers 400 VALIDATION_FAILED to ?status=%s', async (status) => {
      const response = await get(`${route}?status=${status}`, scorer.token);

      expect(response.status).toBe(400);
      const body = expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      expect(JSON.stringify(body.details)).toContain('status');
    });

    it.each([`limit=${String(MAX_PAGE_LIMIT + 1)}`, 'limit=0', 'page=0', 'page=abc'])(
      'answers 400 VALIDATION_FAILED to ?%s',
      async (query) => {
        const response = await get(`${route}?${query}`, scorer.token);

        expect(response.status).toBe(400);
        expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      },
    );

    it('accepts the largest page size', async () => {
      const response = await get(`${route}?limit=${String(MAX_PAGE_LIMIT)}`, scorer.token);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ limit: MAX_PAGE_LIMIT });
    });

    it('answers 400 VALIDATION_FAILED to an organization id that is not an ObjectId', async () => {
      const response = await get(myGamesOf('not-an-id'), scorer.token);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });
  });
});
