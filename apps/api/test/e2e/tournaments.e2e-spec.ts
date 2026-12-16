import { DEFAULT_TOURNAMENT_SETTINGS, LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection, Model } from 'mongoose';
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
import { Season } from '../../src/modules/seasons/schemas/season.schema';
import { Tournament } from '../../src/modules/tournaments/schemas/tournament.schema';
import type { CreateTournamentInput } from '../../src/modules/tournaments/tournaments.types';
import { buildCategoryInput } from '../builders/category.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildTournamentInput, type TournamentReferences } from '../builders/tournament.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const INVALID_ID = 'fake-id';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
/** Every test sets up its season and category through the API: more requests than the default limit. */
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };

/** A response body as a record with a string `id`, failing the test when it has another shape. */
interface Body extends Record<string, unknown> {
  readonly id: string;
}

function bodyOf(body: unknown): Body {
  if (typeof body !== 'object' || body === null || Array.isArray(body) || !('id' in body)) {
    throw new Error('expected a body with an id');
  }
  const { id } = body;
  if (typeof id !== 'string') throw new Error('expected a string id');
  return { ...(body as Record<string, unknown>), id };
}

function under(organizationId: string, resource: 'tournaments' | 'seasons' | 'categories'): string {
  return `/api/organizations/${organizationId}/${resource}`;
}

interface Client {
  get(path: string): request.Test;
  post(path: string): request.Test;
  patch(path: string): request.Test;
  delete(path: string): request.Test;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

describe('Tournaments (e2e)', () => {
  let app: NestExpressApplication;
  let tournamentModel: Model<Tournament>;
  let seasonModel: Model<Season>;
  let categoryModel: Model<Category>;
  let auditLogModel: Model<AuditLog>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let organizationA: string;
  let organizationB: string;
  let route: string;
  let boardToken: string;
  let scorerToken: string;
  let outsiderToken: string;
  let superAdminToken: string;
  let boardOfBToken: string;
  let references: TournamentReferences;

  function client(token: string): Client {
    const server = app.getHttpServer();
    const withToken = (test: request.Test): request.Test => test.set('Authorization', `Bearer ${token}`);
    return {
      get: (path) => withToken(request(server).get(path)),
      post: (path) => withToken(request(server).post(path)),
      patch: (path) => withToken(request(server).patch(path)),
      delete: (path) => withToken(request(server).delete(path)),
    };
  }

  function send(target: Client, method: Method, path: string, body: object = {}): request.Test {
    if (method === 'GET') return target.get(path);
    if (method === 'POST') return target.post(path).send(body);
    if (method === 'PATCH') return target.patch(path).send(body);
    return target.delete(path);
  }

  function asBoard(): Client {
    return client(boardToken);
  }

  async function tokenFor(user: Pick<UserRecord, 'id' | 'tokenVersion'>): Promise<string> {
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    return token;
  }

  async function memberWith(role: string, organizationId: string): Promise<string> {
    const user = await users.create(buildUserInput());
    await organizations.addMembership(organizationId, { userId: user.id, role }, SYSTEM_CONTEXT);
    return tokenFor(user);
  }

  async function createSeason(year = 2026, organizationId = organizationA, token = boardToken): Promise<string> {
    const response = await client(token).post(under(organizationId, 'seasons')).send({ year }).expect(201);
    return bodyOf(response.body as unknown).id;
  }

  async function createCategory(organizationId = organizationA, token = boardToken): Promise<string> {
    const response = await client(token)
      .post(under(organizationId, 'categories'))
      .send(buildCategoryInput())
      .expect(201);
    return bodyOf(response.body as unknown).id;
  }

  async function createTournament(
    overrides: Partial<CreateTournamentInput> = {},
    organizationId = organizationA,
    token = boardToken,
    refs = references,
  ): Promise<Body> {
    const response = await client(token)
      .post(under(organizationId, 'tournaments'))
      .send(buildTournamentInput(refs, overrides))
      .expect(201);
    return bodyOf(response.body as unknown);
  }

  async function createInB(): Promise<Body> {
    const refs = {
      seasonId: await createSeason(2026, organizationB, boardOfBToken),
      categoryId: await createCategory(organizationB, boardOfBToken),
    };
    return createTournament({}, organizationB, boardOfBToken, refs);
  }

  async function setSeasonStatus(seasonId: string, ...statuses: string[]): Promise<void> {
    for (const status of statuses) {
      await asBoard()
        .patch(`${under(organizationA, 'seasons')}/${seasonId}/status`)
        .send({ status })
        .expect(200);
    }
  }

  async function auditEntriesOf(entityId: string): Promise<Record<string, unknown>[]> {
    return auditLogModel.find({ entityId }).sort({ _id: 1 }).lean<Record<string, unknown>[]>().exec();
  }

  async function readOne(id: string): Promise<unknown> {
    return asBoard()
      .get(`${route}/${id}`)
      .then((response) => response.body as unknown);
  }

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED } });
    tournamentModel = app.get<Model<Tournament>>(getModelToken(Tournament.name));
    seasonModel = app.get<Model<Season>>(getModelToken(Season.name));
    categoryModel = app.get<Model<Category>>(getModelToken(Category.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // The 409 tests need the unique indexes; transactions need the collections to exist.
    await Promise.all(
      [Tournament.name, Season.name, Category.name, Organization.name, Membership.name, User.name, AuditLog.name].map(
        (name) => app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );

    organizationA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    organizationB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    route = under(organizationA, 'tournaments');
    boardToken = await memberWith(LEAGUE_ROLES.BOARD, organizationA);
    scorerToken = await memberWith(LEAGUE_ROLES.SCORER, organizationA);
    boardOfBToken = await memberWith(LEAGUE_ROLES.BOARD, organizationB);
    outsiderToken = await tokenFor(await users.create(buildUserInput()));
    superAdminToken = await tokenFor(
      await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] })),
    );
  });

  beforeEach(async () => {
    await Promise.all([tournamentModel.deleteMany({}), seasonModel.deleteMany({}), categoryModel.deleteMany({})]);
    references = { seasonId: await createSeason(), categoryId: await createCategory() };
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('access control', () => {
    const routes = [
      ['GET', 'list'],
      ['GET', 'one'],
      ['POST', 'list'],
      ['PATCH', 'one'],
      ['PATCH', 'status'],
      ['PATCH', 'settings'],
      ['DELETE', 'one'],
    ] as const;

    type Kind = (typeof routes)[number][1];

    function targetOf(kind: Kind, base = route, id = MISSING_ID): string {
      if (kind === 'list') return base;
      return kind === 'one' ? `${base}/${id}` : `${base}/${id}/${kind}`;
    }

    /** A valid body: a new tournament for the list, a rename for one, a status or a settings change. */
    function bodyFor(kind: Kind): object {
      if (kind === 'list') return buildTournamentInput(references);
      if (kind === 'settings') return { changes: { minAppearances: 4 }, reason: 'Fake reason' };
      return kind === 'status' ? { status: 'active' } : { name: 'Fake renamed' };
    }

    it.each(routes)('answers 401 UNAUTHENTICATED to %s %s without a token', async (method, kind) => {
      const server = request(app.getHttpServer());
      const target = targetOf(kind);
      const test =
        method === 'GET'
          ? server.get(target)
          : method === 'POST'
            ? server.post(target)
            : method === 'PATCH'
              ? server.patch(target)
              : server.delete(target);

      const response = await test.send(bodyFor(kind));

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it.each(routes)(
      'answers 403 FORBIDDEN to %s %s for an account that is not a member of the organization',
      async (method, kind) => {
        const response = await send(client(outsiderToken), method, targetOf(kind), bodyFor(kind));

        expect(response.status).toBe(403);
        expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      },
    );

    it.each([
      ['POST', 'list'],
      ['PATCH', 'one'],
      ['PATCH', 'status'],
      ['PATCH', 'settings'],
      ['DELETE', 'one'],
    ] as const)('answers 403 FORBIDDEN to %s %s by a scorer', async (method, kind) => {
      const created = await createTournament();

      const response = await send(client(scorerToken), method, targetOf(kind, route, created.id), bodyFor(kind));

      expect(response.status).toBe(403);
      expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      expect(await tournamentModel.countDocuments().exec()).toBe(1);
      expect(await readOne(created.id)).toStrictEqual(created);
    });

    it('lets a scorer read the list and one tournament', async () => {
      const created = await createTournament();

      const list = await client(scorerToken).get(route);
      const one = await client(scorerToken).get(`${route}/${created.id}`);

      expect(list.body).toStrictEqual({ items: [created], total: 1, page: 1, limit: 20 });
      expect(one.body).toStrictEqual(created);
    });

    it.each([
      ['GET', 'one'],
      ['PATCH', 'one'],
      ['PATCH', 'status'],
      ['PATCH', 'settings'],
      ['DELETE', 'one'],
    ] as const)(
      "answers 404 TOURNAMENT_NOT_FOUND to %s %s of another league's tournament through this league's route",
      async (method, kind) => {
        const ofB = await createInB();

        const response = await send(asBoard(), method, targetOf(kind, route, ofB.id), bodyFor(kind));

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
        const stillThere = await client(boardOfBToken).get(`${under(organizationB, 'tournaments')}/${ofB.id}`);
        expect(stillThere.body).toStrictEqual(ofB);
      },
    );

    it("never lists another league's tournaments", async () => {
      const ofA = await createTournament();
      await createInB();

      const response = await asBoard().get(route);

      expect(response.body).toStrictEqual({ items: [ofA], total: 1, page: 1, limit: 20 });
    });

    it.each([
      ['POST', 'list'],
      ['PATCH', 'one'],
      ['PATCH', 'status'],
      ['PATCH', 'settings'],
      ['DELETE', 'one'],
    ] as const)(
      'answers 404 ORGANIZATION_NOT_FOUND to %s %s by a super admin under an organization that does not exist',
      async (method, kind) => {
        const response = await send(
          client(superAdminToken),
          method,
          targetOf(kind, under(MISSING_ID, 'tournaments')),
          bodyFor(kind),
        );

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'ORGANIZATION_NOT_FOUND' });
        expect(await tournamentModel.countDocuments().exec()).toBe(0);
      },
    );

    it('lets a super admin write in an existing organization without a membership', async () => {
      const response = await client(superAdminToken).post(route).send(buildTournamentInput(references));

      expect(response.status).toBe(201);
      expect(bodyOf(response.body as unknown).leagueId).toBe(organizationA);
    });

    it('answers 400 VALIDATION_FAILED on organizationId for an invalid organization id', async () => {
      const response = await asBoard().get(under(INVALID_ID, 'tournaments'));

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'organizationId', constraints: ['isMongoId'] }],
      });
    });
  });

  describe('POST /api/organizations/:organizationId/tournaments', () => {
    it('answers 201 with a draft with the default settings and records tournament.created without values', async () => {
      const response = await asBoard().post(route).send({
        seasonId: references.seasonId.toUpperCase(),
        categoryId: references.categoryId,
        name: '  Fake Aluminum Cup ',
        slug: 'fake-aluminum-cup',
        startsOn: '2026-03-01',
        endsOn: '2026-07-31',
      });

      expect(response.status).toBe(201);
      expect(response.body).toStrictEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/) as unknown,
        leagueId: organizationA,
        seasonId: references.seasonId,
        categoryId: references.categoryId,
        name: 'Fake Aluminum Cup',
        slug: 'fake-aluminum-cup',
        sport: 'baseball',
        status: 'draft',
        startsOn: '2026-03-01',
        endsOn: '2026-07-31',
        settings: DEFAULT_TOURNAMENT_SETTINGS,
        changeHistory: [],
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      const entries = await auditEntriesOf(bodyOf(response.body as unknown).id);
      expect(entries).toEqual([
        expect.objectContaining({
          action: 'tournament.created',
          entityType: 'tournament',
          changedFields: [
            'seasonId',
            'categoryId',
            'name',
            'slug',
            'sport',
            'status',
            'startsOn',
            'endsOn',
            'settings',
          ],
        }),
      ]);
      expect(JSON.stringify(entries)).not.toContain('Fake Aluminum Cup');
      expect(JSON.stringify(entries)).not.toContain('2026-03-01');
    });

    it.each([
      [{ seasonId: undefined }, 'seasonId', 'isMongoId'],
      [{ categoryId: INVALID_ID }, 'categoryId', 'isMongoId'],
      [{ name: '   ' }, 'name', 'isNotEmpty'],
      [{ name: 'x'.repeat(81) }, 'name', 'maxLength'],
      [{ slug: 'Fake Slug' }, 'slug', 'matches'],
      [{ startsOn: '2026-3-1' }, 'startsOn', 'matches'],
      [{ endsOn: null }, 'endsOn', 'isString'],
      [{ status: 'active' }, 'status', 'whitelistValidation'],
      [{ sport: 'baseball' }, 'sport', 'whitelistValidation'],
      [{ settings: {} }, 'settings', 'whitelistValidation'],
      [{ changeHistory: [] }, 'changeHistory', 'whitelistValidation'],
      [{ leagueId: MISSING_ID }, 'leagueId', 'whitelistValidation'],
    ])('answers 400 VALIDATION_FAILED for %j', async (override, field, constraint) => {
      const response = await asBoard()
        .post(route)
        .send({ ...buildTournamentInput(references), ...override });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field, constraints: expect.arrayContaining([constraint]) as unknown }],
      });
      expect(await tournamentModel.countDocuments().exec()).toBe(0);
    });

    it.each([
      [{ startsOn: '2025-12-01', endsOn: '2026-01-31' }, 'TOURNAMENT_START_OUTSIDE_SEASON_YEAR'],
      [{ startsOn: '2027-01-10', endsOn: '2027-02-10' }, 'TOURNAMENT_START_OUTSIDE_SEASON_YEAR'],
      [{ startsOn: '2026-03-01', endsOn: '2028-01-01' }, 'TOURNAMENT_END_TOO_LATE'],
      [{ startsOn: '2026-03-01', endsOn: '2026-02-28' }, 'TOURNAMENT_DATES_INVALID'],
      [{ startsOn: '2026-02-30', endsOn: '2026-03-31' }, 'TOURNAMENT_DATES_INVALID'],
    ])('answers 400 for the dates %j in season 2026: %s', async (dates, code) => {
      const response = await asBoard().post(route).send(buildTournamentInput(references, dates));

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code });
      expect(await tournamentModel.countDocuments().exec()).toBe(0);
    });

    it('answers 201 for December 2026 to January 2027 in season 2026', async () => {
      const response = await asBoard()
        .post(route)
        .send(buildTournamentInput(references, { startsOn: '2026-12-01', endsOn: '2027-01-31' }));

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ startsOn: '2026-12-01', endsOn: '2027-01-31' });
    });

    it('answers 404 SEASON_NOT_FOUND / CATEGORY_NOT_FOUND for a season or category of another league', async () => {
      const seasonOfB = await createSeason(2026, organizationB, boardOfBToken);
      const categoryOfB = await createCategory(organizationB, boardOfBToken);

      const season = await asBoard()
        .post(route)
        .send(buildTournamentInput({ ...references, seasonId: seasonOfB }));
      const category = await asBoard()
        .post(route)
        .send(buildTournamentInput({ ...references, categoryId: categoryOfB }));
      const missing = await asBoard()
        .post(route)
        .send(buildTournamentInput({ ...references, seasonId: MISSING_ID }));

      expect([season.status, category.status, missing.status]).toEqual([404, 404, 404]);
      expect(season.body).toStrictEqual({ code: 'SEASON_NOT_FOUND' });
      expect(category.body).toStrictEqual({ code: 'CATEGORY_NOT_FOUND' });
      expect(missing.body).toStrictEqual({ code: 'SEASON_NOT_FOUND' });
    });

    it('answers 409 CATEGORY_INACTIVE for a deactivated category', async () => {
      await asBoard()
        .patch(`${under(organizationA, 'categories')}/${references.categoryId}`)
        .send({ active: false })
        .expect(200);

      const response = await asBoard().post(route).send(buildTournamentInput(references));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'CATEGORY_INACTIVE' });
    });

    it('answers 409 SEASON_FINISHED for a finished season', async () => {
      await setSeasonStatus(references.seasonId, 'active', 'finished');

      const response = await asBoard().post(route).send(buildTournamentInput(references));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'SEASON_FINISHED' });
    });

    it('answers 409 TOURNAMENT_SLUG_TAKEN for a slug of the league, and 201 for that slug in another league', async () => {
      await createTournament({ slug: 'fake-shared' });
      const otherSeason = { ...references, seasonId: await createSeason(2027) };

      const taken = await asBoard()
        .post(route)
        .send(buildTournamentInput(otherSeason, { slug: 'fake-shared' }, 2027));
      const inB = await client(boardOfBToken)
        .post(under(organizationB, 'tournaments'))
        .send(
          buildTournamentInput(
            {
              seasonId: await createSeason(2026, organizationB, boardOfBToken),
              categoryId: await createCategory(organizationB, boardOfBToken),
            },
            { slug: 'fake-shared' },
          ),
        );

      expect(taken.status).toBe(409);
      expect(taken.body).toStrictEqual({ code: 'TOURNAMENT_SLUG_TAKEN' });
      expect(inB.status).toBe(201);
    });

    it('answers 409 TOURNAMENT_NAME_TAKEN for a name that differs only in case in the season, 201 in another season', async () => {
      await createTournament({ name: 'Torneo Aluminio' });
      const otherSeason = { ...references, seasonId: await createSeason(2027) };

      const taken = await asBoard()
        .post(route)
        .send(buildTournamentInput(references, { name: 'TORNEO ALUMINIO' }));
      const elsewhere = await asBoard()
        .post(route)
        .send(buildTournamentInput(otherSeason, { name: 'Torneo Aluminio' }, 2027));

      expect(taken.status).toBe(409);
      expect(taken.body).toStrictEqual({ code: 'TOURNAMENT_NAME_TAKEN' });
      expect(elsewhere.status).toBe(201);
    });
  });

  describe('GET /api/organizations/:organizationId/tournaments', () => {
    it('answers 200 newest start first, then by name, with the default page and limit', async () => {
      const older = await createTournament({ name: 'Fake A', startsOn: '2026-01-10' });
      const b = await createTournament({ name: 'fake b', startsOn: '2026-05-01' });
      const c = await createTournament({ name: 'Fake C', startsOn: '2026-05-01' });

      const response = await asBoard().get(route);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({ items: [b, c, older], total: 3, page: 1, limit: 20 });
    });

    it('filters by season, category and status, and pages', async () => {
      const otherRefs = { seasonId: await createSeason(2027), categoryId: await createCategory() };
      const first = await createTournament();
      const second = await createTournament(
        { startsOn: '2027-03-01', endsOn: '2027-07-31' },
        organizationA,
        boardToken,
        otherRefs,
      );
      await asBoard().patch(`${route}/${second.id}/status`).send({ status: 'active' }).expect(200);

      const bySeason = await asBoard().get(`${route}?seasonId=${references.seasonId}`);
      const byCategory = await asBoard().get(`${route}?categoryId=${otherRefs.categoryId}`);
      const byStatus = await asBoard().get(`${route}?status=draft&page=1&limit=5`);

      expect(bySeason.body).toStrictEqual({ items: [first], total: 1, page: 1, limit: 20 });
      expect(byCategory.body).toMatchObject({ items: [{ id: second.id, status: 'active' }], total: 1 });
      expect(byStatus.body).toStrictEqual({ items: [first], total: 1, page: 1, limit: 5 });
    });

    it.each([
      ['seasonId=fake-id', 'seasonId', 'isMongoId'],
      ['categoryId=fake-id', 'categoryId', 'isMongoId'],
      ['status=closed', 'status', 'isIn'],
      ['limit=101', 'limit', 'max'],
    ])('answers 400 VALIDATION_FAILED for ?%s', async (query, field, constraint) => {
      const response = await asBoard().get(`${route}?${query}`);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field, constraints: [constraint] }],
      });
    });

    it.each(['seasonId[$ne]=fake-id', 'categoryId[$ne]=fake-id', 'status[$ne]=draft', 'seasonId[$gt]='])(
      'answers 400 VALIDATION_FAILED for the operator injection ?%s and lists nothing',
      async (query) => {
        await createTournament();

        const response = await asBoard().get(`${route}?${query}`);

        expect(response.status).toBe(400);
        expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
        expect(response.body).not.toHaveProperty('items');
      },
    );
  });

  describe('GET /api/organizations/:organizationId/tournaments/:id', () => {
    it('answers 200 with the tournament', async () => {
      const created = await createTournament();

      const response = await asBoard().get(`${route}/${created.id}`);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual(created);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id and 404 TOURNAMENT_NOT_FOUND for a missing one', async () => {
      const invalid = await asBoard().get(`${route}/${INVALID_ID}`);
      const missing = await asBoard().get(`${route}/${MISSING_ID}`);

      expect(invalid.status).toBe(400);
      expectErrorBody(invalid.body as unknown, 'VALIDATION_FAILED');
      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
    });
  });

  describe('PATCH /api/organizations/:organizationId/tournaments/:id', () => {
    it('answers 200, writes only the changed fields and records tournament.updated with their names', async () => {
      const created = await createTournament();
      const otherCategory = await createCategory();

      const response = await asBoard()
        .patch(`${route}/${created.id}`)
        .send({ name: ' Fake Renamed ', slug: created.slug, categoryId: otherCategory, endsOn: '2027-01-15' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id: created.id,
        name: 'Fake Renamed',
        slug: created.slug,
        categoryId: otherCategory,
        endsOn: '2027-01-15',
      });
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({
        action: 'tournament.updated',
        changedFields: ['name', 'categoryId', 'endsOn'],
      });
      expect(JSON.stringify(entries)).not.toContain('Fake Renamed');
    });

    it('answers 200 and records nothing when no field changes', async () => {
      const created = await createTournament();

      const response = await asBoard()
        .patch(`${route}/${created.id}`)
        .send({ name: created.name, startsOn: created.startsOn });

      expect(response.body).toStrictEqual(created);
      expect(await auditEntriesOf(created.id)).toHaveLength(1);
    });

    it.each([
      [{ startsOn: '2025-12-01' }, 'TOURNAMENT_START_OUTSIDE_SEASON_YEAR'],
      [{ endsOn: '2028-01-01' }, 'TOURNAMENT_END_TOO_LATE'],
      [{ startsOn: '2026-08-01' }, 'TOURNAMENT_DATES_INVALID'],
      [{ endsOn: '2026-02-01' }, 'TOURNAMENT_DATES_INVALID'],
      [{ endsOn: '2026-02-30' }, 'TOURNAMENT_DATES_INVALID'],
    ])('answers 400 for %j checked with the stored other date: %s', async (sent, code) => {
      const created = await createTournament();

      const response = await asBoard().patch(`${route}/${created.id}`).send(sent);

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code });
      expect(await readOne(created.id)).toStrictEqual(created);
    });

    it('edits a tournament of a finished season', async () => {
      const created = await createTournament();
      await setSeasonStatus(references.seasonId, 'active', 'finished');

      const response = await asBoard().patch(`${route}/${created.id}`).send({ startsOn: '2026-04-01' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ startsOn: '2026-04-01' });
    });

    it('answers 409 CATEGORY_INACTIVE and 404 CATEGORY_NOT_FOUND for a bad new category', async () => {
      const created = await createTournament();
      const inactive = await createCategory();
      await asBoard()
        .patch(`${under(organizationA, 'categories')}/${inactive}`)
        .send({ active: false })
        .expect(200);
      const ofB = await createCategory(organizationB, boardOfBToken);

      const toInactive = await asBoard().patch(`${route}/${created.id}`).send({ categoryId: inactive });
      const toOtherLeague = await asBoard().patch(`${route}/${created.id}`).send({ categoryId: ofB });

      expect(toInactive.status).toBe(409);
      expect(toInactive.body).toStrictEqual({ code: 'CATEGORY_INACTIVE' });
      expect(toOtherLeague.status).toBe(404);
      expect(toOtherLeague.body).toStrictEqual({ code: 'CATEGORY_NOT_FOUND' });
    });

    it('answers 409 TOURNAMENT_SLUG_TAKEN and TOURNAMENT_NAME_TAKEN for taken values', async () => {
      const first = await createTournament({ name: 'Torneo Aluminio' });
      const second = await createTournament();

      const slug = await asBoard().patch(`${route}/${second.id}`).send({ slug: first.slug });
      const name = await asBoard().patch(`${route}/${second.id}`).send({ name: 'torneo aluminio' });

      expect(slug.status).toBe(409);
      expect(slug.body).toStrictEqual({ code: 'TOURNAMENT_SLUG_TAKEN' });
      expect(name.status).toBe(409);
      expect(name.body).toStrictEqual({ code: 'TOURNAMENT_NAME_TAKEN' });
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField for an empty body', async () => {
      const created = await createTournament();

      const response = await asBoard().patch(`${route}/${created.id}`).send({});

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: ['name', 'slug', 'categoryId', 'startsOn', 'endsOn'].map((field) => ({
          field,
          constraints: ['atLeastOneField'],
        })),
      });
    });

    it.each([
      [{ seasonId: MISSING_ID }, 'seasonId'],
      [{ status: 'active' }, 'status'],
      [{ settings: {} }, 'settings'],
      [{ changeHistory: [] }, 'changeHistory'],
      [{ sport: 'baseball' }, 'sport'],
      [{ leagueId: MISSING_ID }, 'leagueId'],
      [{ name: null }, 'name'],
      [{ startsOn: '2026/04/01' }, 'startsOn'],
    ])('answers 400 VALIDATION_FAILED for %j', async (sent, field) => {
      const created = await createTournament();

      const response = await asBoard().patch(`${route}/${created.id}`).send(sent);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [expect.objectContaining({ field }) as unknown],
      });
      expect(await readOne(created.id)).toStrictEqual(created);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id and 404 TOURNAMENT_NOT_FOUND for a missing one', async () => {
      const invalid = await asBoard().patch(`${route}/${INVALID_ID}`).send({ name: 'Fake' });
      const missing = await asBoard().patch(`${route}/${MISSING_ID}`).send({ name: 'Fake' });

      expect(invalid.status).toBe(400);
      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
    });
  });

  describe('PATCH /api/organizations/:organizationId/tournaments/:id/status', () => {
    it.each([[['active', 'finished']], [['cancelled']], [['active', 'cancelled']]])(
      'follows the chain %j, recording each change',
      async (steps) => {
        const created = await createTournament();

        for (const status of steps) {
          const response = await asBoard().patch(`${route}/${created.id}/status`).send({ status });
          expect(response.status).toBe(200);
          expect(response.body).toMatchObject({ status });
        }

        const actions = (await auditEntriesOf(created.id)).map((entry) => [entry.action, entry.changedFields]);
        expect(actions.slice(1)).toEqual(steps.map(() => ['tournament.statusChanged', ['status']]));
      },
    );

    it.each([
      [[], 'draft'],
      [[], 'finished'],
      [['active'], 'active'],
      [['active'], 'draft'],
      [['active', 'finished'], 'cancelled'],
      [['cancelled'], 'active'],
    ] as const)('answers 409 TOURNAMENT_STATUS_TRANSITION_INVALID after %j for %s', async (steps, status) => {
      const created = await createTournament();
      for (const step of steps) {
        await asBoard().patch(`${route}/${created.id}/status`).send({ status: step }).expect(200);
      }

      const response = await asBoard().patch(`${route}/${created.id}/status`).send({ status });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_STATUS_TRANSITION_INVALID' });
      expect(await auditEntriesOf(created.id)).toHaveLength(1 + steps.length);
    });

    it.each([[{}], [{ status: 'closed' }], [{ status: null }], [{ status: 'active', name: 'Fake' }]])(
      'answers 400 VALIDATION_FAILED for %j',
      async (sent) => {
        const created = await createTournament();

        const response = await asBoard().patch(`${route}/${created.id}/status`).send(sent);

        expect(response.status).toBe(400);
        expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      },
    );

    it('answers 404 TOURNAMENT_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().patch(`${route}/${MISSING_ID}/status`).send({ status: 'active' });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
    });
  });

  describe('PATCH /api/organizations/:organizationId/tournaments/:id/settings', () => {
    const REASON = 'Fake reason: agreed by the board';

    function settingsOf(id: string): string {
      return `${route}/${id}/settings`;
    }

    async function setStatus(id: string, ...statuses: string[]): Promise<void> {
      for (const status of statuses) {
        await asBoard().patch(`${route}/${id}/status`).send({ status }).expect(200);
      }
    }

    it('answers 200 with the new settings and history, and records names only in the audit log', async () => {
      const created = await createTournament();

      const response = await asBoard()
        .patch(settingsOf(created.id))
        .send({ changes: { minAppearances: 4 }, reason: `  ${REASON} ` });

      expect(response.status).toBe(200);
      const body = bodyOf(response.body as unknown);
      expect(body.settings).toStrictEqual({ ...DEFAULT_TOURNAMENT_SETTINGS, minAppearances: 4 });
      expect(body.changeHistory).toStrictEqual([
        {
          at: expect.stringMatching(ISO_DATE) as unknown,
          actorId: expect.any(String) as unknown,
          field: 'minAppearances',
          from: 5,
          to: 4,
          reason: REASON,
        },
      ]);
      expect(await readOne(created.id)).toStrictEqual(body);
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({
        action: 'tournament.settingsChanged',
        changedFields: ['minAppearances'],
        reason: 'settingsChange',
      });
      expect(JSON.stringify(entries[1])).not.toContain('Fake reason');
      expect(entries[1]).not.toHaveProperty('from');
    });

    it('records the board member as actorId', async () => {
      const created = await createTournament();
      const me = await asBoard().get('/api/me');

      const response = await asBoard()
        .patch(settingsOf(created.id))
        .send({ changes: { innings: 7 }, reason: REASON });

      const { changeHistory } = bodyOf(response.body as unknown);
      expect(changeHistory).toMatchObject([{ actorId: bodyOf(me.body as unknown).id }]);
    });

    it('records several settings with the same instant and leaves out the unchanged ones', async () => {
      const created = await createTournament();

      const response = await asBoard()
        .patch(settingsOf(created.id))
        .send({
          changes: {
            forfeitRuns: 9,
            rosterDeadline: { time: '20:00', days: 1 },
            gameTiebreak: { method: 'coinToss' },
            standingsTiebreakers: [' headToHead ', 'runDifferential'],
          },
          reason: REASON,
        });

      expect(response.status).toBe(200);
      const body = bodyOf(response.body as unknown);
      const history = body.changeHistory as { at: string; field: string; from: unknown; to: unknown }[];
      expect(history.map(({ field, from, to }) => ({ field, from, to }))).toStrictEqual([
        { field: 'rosterDeadline', from: { days: 2, time: '23:59' }, to: { days: 1, time: '20:00' } },
        { field: 'gameTiebreak', from: { method: 'extraInningsThenCoin' }, to: { method: 'coinToss' } },
        { field: 'standingsTiebreakers', from: [], to: ['headToHead', 'runDifferential'] },
      ]);
      expect(new Set(history.map((change) => change.at)).size).toBe(1);
      expect((await auditEntriesOf(created.id))[1]).toMatchObject({
        changedFields: ['rosterDeadline', 'gameTiebreak', 'standingsTiebreakers'],
      });
    });

    it('sets rainMinInnings, then removes it with null', async () => {
      const created = await createTournament();
      await asBoard()
        .patch(settingsOf(created.id))
        .send({ changes: { rainMinInnings: 6 }, reason: REASON })
        .expect(200);

      const response = await asBoard()
        .patch(settingsOf(created.id))
        .send({ changes: { rainMinInnings: null }, reason: REASON });

      expect(response.status).toBe(200);
      const body = bodyOf(response.body as unknown);
      expect(body.settings).not.toHaveProperty('rainMinInnings');
      expect(body.changeHistory).toMatchObject([
        { field: 'rainMinInnings', from: null, to: 6 },
        { field: 'rainMinInnings', from: 6, to: null },
      ]);
    });

    it('removes the extra innings cap when gameTiebreak comes without it', async () => {
      const created = await createTournament();
      await asBoard()
        .patch(settingsOf(created.id))
        .send({ changes: { gameTiebreak: { method: 'extraInnings', maxExtraInnings: 3 } }, reason: REASON })
        .expect(200);

      const response = await asBoard()
        .patch(settingsOf(created.id))
        .send({ changes: { gameTiebreak: { method: 'extraInnings' } }, reason: REASON });

      const body = bodyOf(response.body as unknown);
      expect(body.settings).toMatchObject({ gameTiebreak: { method: 'extraInnings' } });
      expect((body.settings as { gameTiebreak: object }).gameTiebreak).not.toHaveProperty('maxExtraInnings');
    });

    it.each([
      [{ changes: { forfeitRuns: 12 }, reason: REASON }, 'changes.forfeitRuns'],
      [{ changes: { rosterDeadline: { days: 2, time: '24:00' } }, reason: REASON }, 'changes.rosterDeadline.time'],
      [
        { changes: { standingsTiebreakers: Array.from({ length: 11 }, (_, i) => `fake${String(i)}`) }, reason: REASON },
        'changes.standingsTiebreakers',
      ],
      [{ changes: { minAppearances: null }, reason: REASON }, 'changes.minAppearances'],
      [{ changes: { gameTiebreak: null }, reason: REASON }, 'changes.gameTiebreak'],
      [{ changes: { fakeSetting: 1 }, reason: REASON }, 'changes.fakeSetting'],
      [
        { changes: { rosterDeadline: { days: 2, time: '23:59', fakeKey: 1 } }, reason: REASON },
        'changes.rosterDeadline.fakeKey',
      ],
      [
        { changes: { gameTiebreak: { method: 'coinToss', fakeKey: 1 } }, reason: REASON },
        'changes.gameTiebreak.fakeKey',
      ],
      [{ changes: { innings: 7 } }, 'reason'],
      [{ changes: { innings: 7 }, reason: '   ' }, 'reason'],
      [{ changes: { innings: 7 }, reason: 'x'.repeat(501) }, 'reason'],
      [{ reason: REASON }, 'changes'],
      [{ changes: { innings: 7 }, reason: REASON, changeHistory: [] }, 'changeHistory'],
      [{ changes: { innings: 7 }, reason: REASON, settings: {} }, 'settings'],
      [{ changes: { innings: 7, changeHistory: [] }, reason: REASON }, 'changes.changeHistory'],
      [{ changes: { innings: 7, actorId: MISSING_ID }, reason: REASON }, 'changes.actorId'],
      [{ changes: { innings: 7, at: '2020-01-01T00:00:00.000Z' }, reason: REASON }, 'changes.at'],
      [{ changes: { innings: 7, settings: { forfeitRuns: 99 } }, reason: REASON }, 'changes.settings'],
      [{ changes: { forfeitRuns: null }, reason: REASON }, 'changes.forfeitRuns'],
    ])('answers 400 VALIDATION_FAILED for %j on %s', async (sent, field) => {
      const created = await createTournament();

      const response = await asBoard().patch(settingsOf(created.id)).send(sent);

      expect(response.status).toBe(400);
      const { details } = expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      expect(details).toMatchObject({
        fields: expect.arrayContaining([expect.objectContaining({ field })]) as unknown,
      });
      expect(await readOne(created.id)).toStrictEqual(created);
    });

    it.each([[{}], [{ minAppearances: 5, rosterDeadline: { time: '23:59', days: 2 } }]])(
      'answers 400 VALIDATION_FAILED with atLeastOneField when %j changes nothing',
      async (changes) => {
        const created = await createTournament();

        const response = await asBoard().patch(settingsOf(created.id)).send({ changes, reason: REASON });

        expect(response.status).toBe(400);
        const { details } = expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
        expect(details).toMatchObject({
          fields: expect.arrayContaining([
            { field: 'changes.minAppearances', constraints: ['atLeastOneField'] },
          ]) as unknown,
        });
        expect(await auditEntriesOf(created.id)).toHaveLength(1);
      },
    );

    it.each([[[]], [['active']]])('answers 200 after %j (draft or active)', async (steps) => {
      const created = await createTournament();
      await setStatus(created.id, ...steps);

      const response = await asBoard()
        .patch(settingsOf(created.id))
        .send({ changes: { innings: 7 }, reason: REASON });

      expect(response.status).toBe(200);
    });

    it.each([[['active', 'finished']], [['cancelled']]])('answers 409 TOURNAMENT_CLOSED after %j', async (steps) => {
      const created = await createTournament();
      await setStatus(created.id, ...steps);

      const response = await asBoard()
        .patch(settingsOf(created.id))
        .send({ changes: { innings: 7 }, reason: REASON });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_CLOSED' });
      expect((await auditEntriesOf(created.id)).map((entry) => entry.action)).not.toContain(
        'tournament.settingsChanged',
      );
    });

    it('changes the settings of an active tournament of a finished season', async () => {
      const created = await createTournament();
      await setStatus(created.id, 'active');
      await setSeasonStatus(references.seasonId, 'active', 'finished');

      const response = await asBoard()
        .patch(settingsOf(created.id))
        .send({ changes: { innings: 7 }, reason: REASON });

      expect(response.status).toBe(200);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id and 404 TOURNAMENT_NOT_FOUND for a missing one', async () => {
      const sent = { changes: { innings: 7 }, reason: REASON };

      const invalid = await asBoard().patch(settingsOf(INVALID_ID)).send(sent);
      const missing = await asBoard().patch(settingsOf(MISSING_ID)).send(sent);

      expect(invalid.status).toBe(400);
      expectErrorBody(invalid.body as unknown, 'VALIDATION_FAILED');
      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
    });
  });

  describe('DELETE /api/organizations/:organizationId/tournaments/:id', () => {
    it('answers 204 for a draft, removes it and records tournament.deleted', async () => {
      const created = await createTournament();

      const response = await asBoard().delete(`${route}/${created.id.toUpperCase()}`);
      const after = await asBoard().get(`${route}/${created.id}`);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expect(after.status).toBe(404);
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({ action: 'tournament.deleted', entityType: 'tournament' });
      expect(entries[1]).not.toHaveProperty('changedFields');
    });

    it.each([[['active']], [['cancelled']], [['active', 'finished']]])(
      'answers 409 TOURNAMENT_NOT_DRAFT after %j',
      async (steps) => {
        const created = await createTournament();
        for (const status of steps) {
          await asBoard().patch(`${route}/${created.id}/status`).send({ status }).expect(200);
        }

        const response = await asBoard().delete(`${route}/${created.id}`);

        expect(response.status).toBe(409);
        expect(response.body).toStrictEqual({ code: 'TOURNAMENT_NOT_DRAFT' });
        expect(await tournamentModel.countDocuments().exec()).toBe(1);
      },
    );

    it('answers 400 VALIDATION_FAILED for an invalid id and 404 TOURNAMENT_NOT_FOUND for a missing one', async () => {
      const invalid = await asBoard().delete(`${route}/${INVALID_ID}`);
      const missing = await asBoard().delete(`${route}/${MISSING_ID}`);

      expect(invalid.status).toBe(400);
      expectErrorBody(invalid.body as unknown, 'VALIDATION_FAILED');
      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
    });
  });

  describe('category and season in use', () => {
    it('blocks deleting the category and the season of a tournament until the draft is deleted', async () => {
      const created = await createTournament();
      const categoryRoute = `${under(organizationA, 'categories')}/${references.categoryId}`;
      const seasonRoute = `${under(organizationA, 'seasons')}/${references.seasonId}`;

      const categoryInUse = await asBoard().delete(categoryRoute);
      const seasonInUse = await asBoard().delete(seasonRoute);
      await asBoard().delete(`${route}/${created.id}`).expect(204);
      const categoryDeleted = await asBoard().delete(categoryRoute);
      const seasonDeleted = await asBoard().delete(seasonRoute);

      expect(categoryInUse.status).toBe(409);
      expect(categoryInUse.body).toStrictEqual({ code: 'CATEGORY_IN_USE' });
      expect(seasonInUse.status).toBe(409);
      expect(seasonInUse.body).toStrictEqual({ code: 'SEASON_HAS_TOURNAMENTS' });
      expect(categoryDeleted.status).toBe(204);
      expect(seasonDeleted.status).toBe(204);
    });
  });
});
