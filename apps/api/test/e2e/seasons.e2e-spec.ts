import { LEAGUE_ROLES, type SeasonResponse, type SeasonStatus } from '@baseball-tournaments/contracts/baseball';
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
import { Season } from '../../src/modules/seasons/schemas/season.schema';
import type { CreateSeasonInput } from '../../src/modules/seasons/seasons.types';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildSeasonInput } from '../builders/season.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const INVALID_ID = 'fake-id';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const STATUSES: readonly string[] = ['planned', 'active', 'finished'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSeasonStatus(value: unknown): value is SeasonStatus {
  return typeof value === 'string' && STATUSES.includes(value);
}

/** Narrows a response body to a season, failing the test when it has another shape. */
function seasonOf(body: unknown): SeasonResponse {
  if (
    !isRecord(body) ||
    typeof body.id !== 'string' ||
    typeof body.leagueId !== 'string' ||
    typeof body.year !== 'number' ||
    !isSeasonStatus(body.status) ||
    typeof body.createdAt !== 'string' ||
    typeof body.updatedAt !== 'string'
  ) {
    throw new Error('expected a season body');
  }
  return {
    id: body.id,
    leagueId: body.leagueId,
    ...(typeof body.name === 'string' ? { name: body.name } : {}),
    year: body.year,
    status: body.status,
    createdAt: body.createdAt,
    updatedAt: body.updatedAt,
  };
}

function seasonsOf(organizationId: string): string {
  return `/api/organizations/${organizationId}/seasons`;
}

interface Client {
  get(path: string): request.Test;
  post(path: string): request.Test;
  patch(path: string): request.Test;
  delete(path: string): request.Test;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

describe('Seasons (e2e)', () => {
  let app: NestExpressApplication;
  let seasonModel: Model<Season>;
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

  async function createSeason(
    overrides: Partial<CreateSeasonInput> = {},
    target = route,
    token = boardToken,
  ): Promise<SeasonResponse> {
    const response = await client(token).post(target).send(buildSeasonInput(overrides)).expect(201);
    return seasonOf(response.body as unknown);
  }

  async function auditEntriesOf(entityId: string): Promise<Record<string, unknown>[]> {
    return auditLogModel.find({ entityId }).sort({ _id: 1 }).lean<Record<string, unknown>[]>().exec();
  }

  async function revisionOf(id: string): Promise<unknown> {
    const stored = await seasonModel.collection.findOne({ _id: new Types.ObjectId(id) });
    return stored?.revision;
  }

  beforeAll(async () => {
    app = await createTestApp();
    seasonModel = app.get<Model<Season>>(getModelToken(Season.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // The 409 tests need the unique indexes; transactions need the collections to exist.
    await Promise.all(
      [Season.name, Organization.name, Membership.name, User.name, AuditLog.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );

    organizationA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    organizationB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    route = seasonsOf(organizationA);
    boardToken = await memberWith(LEAGUE_ROLES.BOARD, organizationA);
    scorerToken = await memberWith(LEAGUE_ROLES.SCORER, organizationA);
    boardOfBToken = await memberWith(LEAGUE_ROLES.BOARD, organizationB);
    outsiderToken = await tokenFor(await users.create(buildUserInput()));
    superAdminToken = await tokenFor(
      await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] })),
    );
  });

  beforeEach(async () => {
    await seasonModel.deleteMany({});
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
      ['DELETE', 'one'],
    ] as const;

    type Kind = (typeof routes)[number][1];

    function targetOf(kind: Kind, base = route, id = MISSING_ID): string {
      if (kind === 'list') return base;
      return kind === 'one' ? `${base}/${id}` : `${base}/${id}/status`;
    }

    /** A valid body for the route: a new season for the list, a rename for one, a status for its status. */
    function bodyOf(kind: Kind): object {
      if (kind === 'list') return buildSeasonInput();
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

      const response = await test.send(bodyOf(kind));

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it.each(routes)(
      'answers 403 FORBIDDEN to %s %s for an account that is not a member of the organization',
      async (method, kind) => {
        const response = await send(client(outsiderToken), method, targetOf(kind), bodyOf(kind));

        expect(response.status).toBe(403);
        expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      },
    );

    it.each([
      ['POST', 'list'],
      ['PATCH', 'one'],
      ['PATCH', 'status'],
      ['DELETE', 'one'],
    ] as const)('answers 403 FORBIDDEN to %s %s by a scorer', async (method, kind) => {
      const created = await createSeason({ name: 'Fake protected' });

      const response = await send(client(scorerToken), method, targetOf(kind, route, created.id), bodyOf(kind));

      expect(response.status).toBe(403);
      expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      expect(await seasonModel.countDocuments().exec()).toBe(1);
      expect(
        await asBoard()
          .get(`${route}/${created.id}`)
          .then((r) => r.body as unknown),
      ).toStrictEqual(created);
    });

    it('lets a scorer read the list and one season', async () => {
      const created = await createSeason();

      const list = await client(scorerToken).get(route);
      const one = await client(scorerToken).get(`${route}/${created.id}`);

      expect(list.status).toBe(200);
      expect(one.body).toStrictEqual(created);
    });

    it.each([
      ['GET', 'one'],
      ['PATCH', 'one'],
      ['PATCH', 'status'],
      ['DELETE', 'one'],
    ] as const)(
      "answers 404 SEASON_NOT_FOUND to %s %s of another league's season through this league's route",
      async (method, kind) => {
        const ofB = await createSeason({}, seasonsOf(organizationB), boardOfBToken);

        const response = await send(asBoard(), method, targetOf(kind, route, ofB.id), bodyOf(kind));

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'SEASON_NOT_FOUND' });
        const stillThere = await client(boardOfBToken).get(`${seasonsOf(organizationB)}/${ofB.id}`);
        expect(stillThere.body).toStrictEqual(ofB);
        expect(await revisionOf(ofB.id)).toBe(0);
      },
    );

    it("never lists another league's seasons", async () => {
      const ofA = await createSeason();
      await createSeason({}, seasonsOf(organizationB), boardOfBToken);

      const response = await asBoard().get(route);

      expect(response.body).toStrictEqual({ items: [ofA], total: 1, page: 1, limit: 20 });
    });

    it.each([
      ['POST', 'list'],
      ['PATCH', 'one'],
      ['PATCH', 'status'],
      ['DELETE', 'one'],
    ] as const)(
      'answers 404 ORGANIZATION_NOT_FOUND to %s %s by a super admin under an organization that does not exist',
      async (method, kind) => {
        const response = await send(
          client(superAdminToken),
          method,
          targetOf(kind, seasonsOf(MISSING_ID)),
          bodyOf(kind),
        );

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'ORGANIZATION_NOT_FOUND' });
        expect(await seasonModel.countDocuments().exec()).toBe(0);
      },
    );

    it('lets a super admin write in an existing organization without a membership', async () => {
      const response = await client(superAdminToken).post(route).send(buildSeasonInput());

      expect(response.status).toBe(201);
      expect(seasonOf(response.body as unknown).leagueId).toBe(organizationA);
    });

    it('answers 400 VALIDATION_FAILED on organizationId for an invalid organization id', async () => {
      const response = await asBoard().get(seasonsOf(INVALID_ID));

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'organizationId', constraints: ['isMongoId'] }],
      });
    });
  });

  describe('POST /api/organizations/:organizationId/seasons', () => {
    it('answers 201 with only the public fields, planned, and records season.created without values', async () => {
      const response = await asBoard().post(route).send({ name: '  Fake Cup ', year: 2026 });

      expect(response.status).toBe(201);
      const created = seasonOf(response.body as unknown);
      expect(response.body).toStrictEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/) as unknown,
        leagueId: organizationA,
        name: 'Fake Cup',
        year: 2026,
        status: 'planned',
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      const entries = await auditEntriesOf(created.id);
      expect(entries).toEqual([
        expect.objectContaining({
          action: 'season.created',
          entityType: 'season',
          changedFields: ['name', 'year', 'status'],
        }),
      ]);
      expect(JSON.stringify(entries)).not.toContain('Fake Cup');
      expect(JSON.stringify(entries)).not.toContain('2026,');
    });

    it.each([[{ year: 2027 }], [{ year: 2027, name: '   ' }]])('answers 201 without name for %j', async (sent) => {
      const response = await asBoard().post(route).send(sent);

      expect(response.status).toBe(201);
      expect(response.body).not.toHaveProperty('name');
      const entries = await auditEntriesOf(seasonOf(response.body as unknown).id);
      expect(entries[0]).toMatchObject({ changedFields: ['year', 'status'] });
    });

    it.each([
      [{}, 'year', 'isInt'],
      [{ year: '2026' }, 'year', 'isInt'],
      [{ year: 2026.5 }, 'year', 'isInt'],
      [{ year: 1999 }, 'year', 'min'],
      [{ year: 2101 }, 'year', 'max'],
      [{ year: 2026, name: 'x'.repeat(61) }, 'name', 'maxLength'],
      [{ year: 2026, status: 'active' }, 'status', 'whitelistValidation'],
      [{ year: 2026, leagueId: MISSING_ID }, 'leagueId', 'whitelistValidation'],
      [{ year: 2026, revision: 7 }, 'revision', 'whitelistValidation'],
    ])('answers 400 VALIDATION_FAILED for %j', async (sent, field, constraint) => {
      const response = await asBoard().post(route).send(sent);

      expect(response.status).toBe(400);
      const details = expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details;
      expect(details).toEqual({
        fields: [{ field, constraints: expect.arrayContaining([constraint]) as unknown }],
      });
      expect(await seasonModel.countDocuments().exec()).toBe(0);
    });

    it('answers 400 VALIDATION_FAILED for a null name', async () => {
      const response = await asBoard().post(route).send({ year: 2026, name: null });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [expect.objectContaining({ field: 'name' }) as unknown],
      });
    });

    it('answers 409 SEASON_YEAR_TAKEN for a year the league already has', async () => {
      await createSeason({ year: 2026 });

      const response = await asBoard().post(route).send({ year: 2026, name: 'Fake Other' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'SEASON_YEAR_TAKEN' });
    });

    it('answers 201 for the same year in another league and for a repeated name', async () => {
      await createSeason({ year: 2026, name: 'Fake Shared' });

      const inB = await client(boardOfBToken).post(seasonsOf(organizationB)).send({ year: 2026 });
      const sameName = await asBoard().post(route).send({ year: 2027, name: 'Fake Shared' });

      expect(inB.status).toBe(201);
      expect(sameName.status).toBe(201);
    });
  });

  describe('GET /api/organizations/:organizationId/seasons', () => {
    it('answers 200 newest year first, with the default page and limit', async () => {
      const older = await createSeason({ year: 2024 });
      const newest = await createSeason({ year: 2026 });
      const middle = await createSeason({ year: 2025 });

      const response = await asBoard().get(route);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({ items: [newest, middle, older], total: 3, page: 1, limit: 20 });
    });

    it('filters by status and pages', async () => {
      const planned = await createSeason({ year: 2025 });
      const active = await createSeason({ year: 2026 });
      await asBoard().patch(`${route}/${active.id}/status`).send({ status: 'active' }).expect(200);

      const onlyPlanned = await asBoard().get(`${route}?status=planned`);
      const onlyActive = await asBoard().get(`${route}?status=active&page=1&limit=5`);

      expect(onlyPlanned.body).toStrictEqual({ items: [planned], total: 1, page: 1, limit: 20 });
      expect(onlyActive.body).toMatchObject({ total: 1, page: 1, limit: 5 });
    });

    it('answers 400 VALIDATION_FAILED for an unknown status', async () => {
      const response = await asBoard().get(`${route}?status=closed`);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'status', constraints: ['isIn'] }],
      });
    });

    it('answers 400 VALIDATION_FAILED for an operator object in status instead of running it as a filter', async () => {
      await createSeason();

      const response = await asBoard().get(`${route}?status[$ne]=closed`);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: '<invalid-field>', constraints: ['whitelistValidation'] }],
      });
    });

    it('answers 400 VALIDATION_FAILED for a limit over the maximum', async () => {
      const response = await asBoard().get(`${route}?limit=101`);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'limit', constraints: ['max'] }],
      });
    });
  });

  describe('GET /api/organizations/:organizationId/seasons/:id', () => {
    it('answers 200 with the season', async () => {
      const created = await createSeason();

      const response = await asBoard().get(`${route}/${created.id}`);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual(created);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asBoard().get(`${route}/${INVALID_ID}`);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('answers 404 SEASON_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().get(`${route}/${MISSING_ID}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'SEASON_NOT_FOUND' });
    });
  });

  describe('PATCH /api/organizations/:organizationId/seasons/:id', () => {
    it('answers 200 with the new name, records season.updated with field names only and bumps revision', async () => {
      const created = await createSeason();

      const response = await asBoard().patch(`${route}/${created.id}`).send({ name: ' Fake Renamed ' });

      expect(response.status).toBe(200);
      expect(seasonOf(response.body as unknown)).toMatchObject({ id: created.id, name: 'Fake Renamed' });
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({ action: 'season.updated', changedFields: ['name'] });
      expect(JSON.stringify(entries)).not.toContain('Fake Renamed');
      expect(await revisionOf(created.id)).toBe(1);
    });

    it('removes the name with an empty string', async () => {
      const created = await createSeason();

      const response = await asBoard().patch(`${route}/${created.id}`).send({ name: '  ' });

      expect(response.status).toBe(200);
      expect(response.body).not.toHaveProperty('name');
      expect(await seasonModel.collection.countDocuments({ name: { $exists: true } })).toBe(0);
      expect((await auditEntriesOf(created.id))[1]).toMatchObject({
        action: 'season.updated',
        changedFields: ['name'],
      });
    });

    it('renames a finished season and records season.updated', async () => {
      const created = await createSeason();
      await asBoard().patch(`${route}/${created.id}/status`).send({ status: 'active' }).expect(200);
      await asBoard().patch(`${route}/${created.id}/status`).send({ status: 'finished' }).expect(200);

      const response = await asBoard().patch(`${route}/${created.id}`).send({ name: 'Fake Closed Cup' });

      expect(response.status).toBe(200);
      expect(seasonOf(response.body as unknown)).toMatchObject({ name: 'Fake Closed Cup', status: 'finished' });
      const actions = (await auditEntriesOf(created.id)).map((entry) => entry.action);
      expect(actions.at(-1)).toBe('season.updated');
    });

    it('answers 200 and records nothing when the name does not change', async () => {
      const created = await createSeason();

      const response = await asBoard().patch(`${route}/${created.id}`).send({ name: created.name });

      expect(response.body).toStrictEqual(created);
      expect(await auditEntriesOf(created.id)).toHaveLength(1);
      expect(await revisionOf(created.id)).toBe(0);
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField for an empty body', async () => {
      const created = await createSeason();

      const response = await asBoard().patch(`${route}/${created.id}`).send({});

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'name', constraints: ['atLeastOneField'] }],
      });
    });

    it.each([
      [{ year: 2030 }, 'year'],
      [{ status: 'active' }, 'status'],
      [{ name: null }, 'name'],
      [{ leagueId: MISSING_ID }, 'leagueId'],
      [{ revision: 7 }, 'revision'],
    ])('answers 400 VALIDATION_FAILED for %j', async (sent, field) => {
      const created = await createSeason();

      const response = await asBoard().patch(`${route}/${created.id}`).send(sent);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [expect.objectContaining({ field }) as unknown],
      });
      expect(
        await asBoard()
          .get(`${route}/${created.id}`)
          .then((r) => r.body as unknown),
      ).toStrictEqual(created);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asBoard().patch(`${route}/${INVALID_ID}`).send({ name: 'Fake' });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'id', constraints: ['isMongoId'] }],
      });
    });

    it('answers 404 SEASON_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().patch(`${route}/${MISSING_ID}`).send({ name: 'Fake' });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'SEASON_NOT_FOUND' });
    });
  });

  describe('PATCH /api/organizations/:organizationId/seasons/:id/status', () => {
    it('follows planned → active → finished, recording each change and bumping revision', async () => {
      const created = await createSeason();

      const activated = await asBoard().patch(`${route}/${created.id}/status`).send({ status: 'active' });
      const finished = await asBoard().patch(`${route}/${created.id}/status`).send({ status: 'finished' });

      expect(activated.status).toBe(200);
      expect(seasonOf(activated.body as unknown).status).toBe('active');
      expect(seasonOf(finished.body as unknown).status).toBe('finished');
      const actions = (await auditEntriesOf(created.id)).map((entry) => [entry.action, entry.changedFields]);
      expect(actions).toEqual([
        ['season.created', ['name', 'year', 'status']],
        ['season.statusChanged', ['status']],
        ['season.statusChanged', ['status']],
      ]);
      expect(await revisionOf(created.id)).toBe(2);
    });

    it.each([
      [[], 'planned'],
      [[], 'finished'],
      [['active'], 'active'],
      [['active'], 'planned'],
      [['active', 'finished'], 'active'],
      [['active', 'finished'], 'finished'],
    ] as const)('answers 409 SEASON_STATUS_TRANSITION_INVALID after %j for %s', async (steps, status) => {
      const created = await createSeason();
      for (const step of steps) {
        await asBoard().patch(`${route}/${created.id}/status`).send({ status: step }).expect(200);
      }

      const response = await asBoard().patch(`${route}/${created.id}/status`).send({ status });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'SEASON_STATUS_TRANSITION_INVALID' });
      expect(await auditEntriesOf(created.id)).toHaveLength(1 + steps.length);
    });

    it.each([[{}], [{ status: 'closed' }], [{ status: null }], [{ status: 'active', name: 'Fake' }]])(
      'answers 400 VALIDATION_FAILED for %j',
      async (sent) => {
        const created = await createSeason();

        const response = await asBoard().patch(`${route}/${created.id}/status`).send(sent);

        expect(response.status).toBe(400);
        expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      },
    );

    it('answers 404 SEASON_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().patch(`${route}/${MISSING_ID}/status`).send({ status: 'active' });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'SEASON_NOT_FOUND' });
    });
  });

  describe('ids in upper case', () => {
    it('reads, changes and deletes with an upper-case id, auditing the stored lower-case id', async () => {
      const created = await createSeason();
      const upper = `${route}/${created.id.toUpperCase()}`;

      const read = await asBoard().get(upper);
      const renamed = await asBoard().patch(upper).send({ name: 'Fake upper' });
      const changed = await asBoard().patch(`${upper}/status`).send({ status: 'active' });
      const deleted = await asBoard().delete(upper);

      expect(read.body).toStrictEqual(created);
      expect(renamed.status).toBe(200);
      expect(changed.status).toBe(200);
      expect(deleted.status).toBe(204);
      const actions = (await auditEntriesOf(created.id)).map((entry) => entry.action);
      expect(actions).toEqual(['season.created', 'season.updated', 'season.statusChanged', 'season.deleted']);
    });
  });

  describe('DELETE /api/organizations/:organizationId/seasons/:id', () => {
    it('answers 204 for a season without tournaments, removes it and records season.deleted', async () => {
      const created = await createSeason();

      const response = await asBoard().delete(`${route}/${created.id}`);
      const after = await asBoard().get(`${route}/${created.id}`);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expect(after.status).toBe(404);
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({ action: 'season.deleted', entityType: 'season' });
      expect(entries[1]).not.toHaveProperty('changedFields');
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asBoard().delete(`${route}/${INVALID_ID}`);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('answers 404 SEASON_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().delete(`${route}/${MISSING_ID}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'SEASON_NOT_FOUND' });
    });
  });
});
