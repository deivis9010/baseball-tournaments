import { LEAGUE_ROLES, type UmpireResponse } from '@baseball-tournaments/contracts/baseball';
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
import { Umpire } from '../../src/modules/umpires/schemas/umpire.schema';
import type { CreateUmpireInput } from '../../src/modules/umpires/umpires.types';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildUmpireInput } from '../builders/umpire.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const INVALID_ID = 'fake-id';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrows a response body to an umpire, failing the test when it has another shape. */
function umpireOf(body: unknown): UmpireResponse {
  if (
    !isRecord(body) ||
    typeof body.id !== 'string' ||
    typeof body.leagueId !== 'string' ||
    typeof body.name !== 'string' ||
    typeof body.active !== 'boolean' ||
    typeof body.createdAt !== 'string' ||
    typeof body.updatedAt !== 'string'
  ) {
    throw new Error('expected an umpire body');
  }
  return {
    id: body.id,
    leagueId: body.leagueId,
    name: body.name,
    active: body.active,
    createdAt: body.createdAt,
    updatedAt: body.updatedAt,
  };
}

function umpiresOf(organizationId: string): string {
  return `/api/organizations/${organizationId}/umpires`;
}

interface Client {
  get(path: string): request.Test;
  post(path: string): request.Test;
  patch(path: string): request.Test;
  delete(path: string): request.Test;
}

type Method = 'GET' | 'POST' | 'PATCH';

describe('Umpires (e2e)', () => {
  let app: NestExpressApplication;
  let umpireModel: Model<Umpire>;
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
    return target.patch(path).send(body);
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

  async function createUmpire(
    overrides: Partial<CreateUmpireInput> = {},
    target = route,
    token = boardToken,
  ): Promise<UmpireResponse> {
    const response = await client(token).post(target).send(buildUmpireInput(overrides)).expect(201);
    return umpireOf(response.body as unknown);
  }

  async function auditEntriesOf(entityId: string): Promise<Record<string, unknown>[]> {
    return auditLogModel.find({ entityId }).sort({ _id: 1 }).lean<Record<string, unknown>[]>().exec();
  }

  async function storedOf(id: string): Promise<Record<string, unknown> | null> {
    return umpireModel.collection.findOne({ _id: new Types.ObjectId(id) });
  }

  beforeAll(async () => {
    app = await createTestApp();
    umpireModel = app.get<Model<Umpire>>(getModelToken(Umpire.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // The 409 tests need the unique indexes; transactions need the collections to exist.
    await Promise.all(
      [Umpire.name, Organization.name, Membership.name, User.name, AuditLog.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );

    organizationA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    organizationB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    route = umpiresOf(organizationA);
    boardToken = await memberWith(LEAGUE_ROLES.BOARD, organizationA);
    scorerToken = await memberWith(LEAGUE_ROLES.SCORER, organizationA);
    boardOfBToken = await memberWith(LEAGUE_ROLES.BOARD, organizationB);
    outsiderToken = await tokenFor(await users.create(buildUserInput()));
    superAdminToken = await tokenFor(
      await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] })),
    );
  });

  beforeEach(async () => {
    await umpireModel.deleteMany({});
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
    ] as const;

    function targetOf(kind: 'list' | 'one'): string {
      return kind === 'list' ? route : `${route}/${MISSING_ID}`;
    }

    it.each(routes)('answers 401 UNAUTHENTICATED to %s %s without a token', async (method, kind) => {
      const server = request(app.getHttpServer());
      const target = targetOf(kind);
      const test =
        method === 'GET' ? server.get(target) : method === 'POST' ? server.post(target) : server.patch(target);

      const response = await test.send({ name: 'Fake Umpire' });

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it.each(routes)(
      'answers 403 FORBIDDEN to %s %s for an account that is not a member of the organization',
      async (method, kind) => {
        const response = await send(client(outsiderToken), method, targetOf(kind), { name: 'Fake Umpire' });

        expect(response.status).toBe(403);
        expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      },
    );

    it.each(['POST', 'PATCH'] as const)('answers 403 FORBIDDEN to %s by a scorer', async (method) => {
      const created = await createUmpire({ name: 'Fake protected' });
      const target = method === 'POST' ? route : `${route}/${created.id}`;

      const response = await send(client(scorerToken), method, target, { name: 'Fake renamed' });

      expect(response.status).toBe(403);
      expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      expect(await umpireModel.countDocuments().exec()).toBe(1);
      expect(await umpireModel.exists({ name: 'Fake protected' }).exec()).not.toBeNull();
    });

    it('lets a scorer read the list and one umpire', async () => {
      const created = await createUmpire();

      const list = await client(scorerToken).get(route);
      const one = await client(scorerToken).get(`${route}/${created.id}`);

      expect(list.body).toStrictEqual({ items: [created], total: 1, page: 1, limit: 20 });
      expect(one.body).toStrictEqual(created);
    });

    it.each(['GET', 'PATCH'] as const)(
      "answers 404 UMPIRE_NOT_FOUND to %s of another league's umpire through this league's route",
      async (method) => {
        const ofB = await createUmpire({}, umpiresOf(organizationB), boardOfBToken);

        const response = await send(asBoard(), method, `${route}/${ofB.id}`, { name: 'Fake hijacked' });

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'UMPIRE_NOT_FOUND' });
        const stillThere = await client(boardOfBToken).get(`${umpiresOf(organizationB)}/${ofB.id}`);
        expect(stillThere.body).toStrictEqual(ofB);
      },
    );

    it("never lists another league's umpires", async () => {
      const ofA = await createUmpire();
      await createUmpire({}, umpiresOf(organizationB), boardOfBToken);

      const response = await asBoard().get(route);

      expect(response.body).toStrictEqual({ items: [ofA], total: 1, page: 1, limit: 20 });
    });

    it.each(['POST', 'PATCH'] as const)(
      'answers 404 ORGANIZATION_NOT_FOUND to %s by a super admin under an organization that does not exist',
      async (method) => {
        const target = method === 'POST' ? umpiresOf(MISSING_ID) : `${umpiresOf(MISSING_ID)}/${MISSING_ID}`;

        const response = await send(client(superAdminToken), method, target, buildUmpireInput());

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'ORGANIZATION_NOT_FOUND' });
        expect(await umpireModel.countDocuments().exec()).toBe(0);
      },
    );

    it('lets a super admin write in an existing organization without a membership', async () => {
      const response = await client(superAdminToken).post(route).send(buildUmpireInput());

      expect(response.status).toBe(201);
      expect(umpireOf(response.body as unknown).leagueId).toBe(organizationA);
    });

    it('answers 400 VALIDATION_FAILED on organizationId for an invalid organization id', async () => {
      const response = await asBoard().get(umpiresOf(INVALID_ID));

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'organizationId', constraints: ['isMongoId'] }],
      });
    });
  });

  describe('POST /api/organizations/:organizationId/umpires', () => {
    it('answers 201 with only the public fields, active, and records umpire.created without values', async () => {
      const response = await asBoard().post(route).send({ name: '  Fake Umpire Uno ' });

      expect(response.status).toBe(201);
      const created = umpireOf(response.body as unknown);
      expect(response.body).toStrictEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/) as unknown,
        leagueId: organizationA,
        name: 'Fake Umpire Uno',
        active: true,
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      expect(await storedOf(created.id)).toMatchObject({ revision: 0 });
      const entries = await auditEntriesOf(created.id);
      expect(entries).toEqual([
        expect.objectContaining({ action: 'umpire.created', entityType: 'umpire', changedFields: ['name', 'active'] }),
      ]);
      expect(JSON.stringify(entries)).not.toContain('Fake Umpire Uno');
    });

    it.each([
      [{ name: '  ' }, 'name', 'isNotEmpty'],
      [{ name: 'x'.repeat(81) }, 'name', 'maxLength'],
      [{ name: 'Fake', active: false }, 'active', 'whitelistValidation'],
      [{ name: 'Fake', phone: '0000000000' }, 'phone', 'whitelistValidation'],
      [{ name: 'Fake', position: 'home' }, 'position', 'whitelistValidation'],
      [{ name: 'Fake', revision: 5 }, 'revision', 'whitelistValidation'],
      [{ name: 'Fake', leagueId: MISSING_ID }, 'leagueId', 'whitelistValidation'],
    ])('answers 400 VALIDATION_FAILED for %j', async (sent, field, constraint) => {
      const response = await asBoard().post(route).send(sent);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field, constraints: [constraint] }],
      });
      expect(await umpireModel.countDocuments().exec()).toBe(0);
    });

    it('answers 400 VALIDATION_FAILED for a missing name', async () => {
      const response = await asBoard().post(route).send({});

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'name', constraints: expect.arrayContaining(['isString']) as unknown }],
      });
    });

    it('answers 409 UMPIRE_NAME_TAKEN for a name that differs only in case, without echoing it', async () => {
      await createUmpire({ name: 'Fake Úmpire Uno' });

      const response = await asBoard().post(route).send({ name: 'FAKE ÚMPIRE UNO' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'UMPIRE_NAME_TAKEN' });
      expect(response.text).not.toContain('ÚMPIRE');
    });

    it('answers 201 for a name that differs only by an accent', async () => {
      await createUmpire({ name: 'Fake Úmpire Uno' });

      const response = await asBoard().post(route).send({ name: 'Fake Umpire Uno' });

      expect(response.status).toBe(201);
    });

    it('answers 201 for the same name in another league', async () => {
      await createUmpire({ name: 'Fake Umpire Uno' });

      const response = await client(boardOfBToken).post(umpiresOf(organizationB)).send({ name: 'Fake Umpire Uno' });

      expect(response.status).toBe(201);
    });
  });

  describe('GET /api/organizations/:organizationId/umpires', () => {
    it('answers 200 ordered by name ignoring case, with the default page and limit and no revision', async () => {
      const zeta = await createUmpire({ name: 'Fake zeta' });
      const beta = await createUmpire({ name: 'FAKE BETA' });
      const alfa = await createUmpire({ name: 'fake alfa' });

      const response = await asBoard().get(route);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({ items: [alfa, beta, zeta], total: 3, page: 1, limit: 20 });
      expect(response.text).not.toContain('revision');
    });

    it('filters by active and pages', async () => {
      const active = await createUmpire({ name: 'Fake Active' });
      const inactive = await createUmpire({ name: 'Fake Inactive' });
      await asBoard().patch(`${route}/${inactive.id}`).send({ active: false }).expect(200);

      const onlyActive = await asBoard().get(`${route}?active=true`);
      const onlyInactive = await asBoard().get(`${route}?active=false&page=1&limit=5`);
      const pageTwo = await asBoard().get(`${route}?page=2&limit=1`);

      expect(onlyActive.body).toStrictEqual({ items: [active], total: 1, page: 1, limit: 20 });
      expect(onlyInactive.body).toMatchObject({ total: 1, page: 1, limit: 5 });
      expect(pageTwo.body).toMatchObject({ total: 2, page: 2, limit: 1, items: [{ id: inactive.id }] });
    });

    it('answers 400 VALIDATION_FAILED for an active that is not a boolean', async () => {
      const response = await asBoard().get(`${route}?active=yes`);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'active', constraints: ['isBoolean'] }],
      });
    });

    it('answers 400 VALIDATION_FAILED for a limit above the maximum', async () => {
      const response = await asBoard().get(`${route}?limit=${String(MAX_PAGE_LIMIT + 1)}`);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'limit', constraints: ['max'] }],
      });
    });
  });

  describe('GET /api/organizations/:organizationId/umpires/:id', () => {
    it('answers 200 with the umpire, also for an upper-case id', async () => {
      const created = await createUmpire();

      const response = await asBoard().get(`${route}/${created.id}`);
      const upper = await asBoard().get(`${route}/${created.id.toUpperCase()}`);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual(created);
      expect(upper.body).toStrictEqual(created);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asBoard().get(`${route}/${INVALID_ID}`);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('answers 404 UMPIRE_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().get(`${route}/${MISSING_ID}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'UMPIRE_NOT_FOUND' });
    });
  });

  describe('PATCH /api/organizations/:organizationId/umpires/:id', () => {
    it('answers 200 with the new name and records umpire.updated with the field name only', async () => {
      const created = await createUmpire();

      const response = await asBoard().patch(`${route}/${created.id}`).send({ name: ' Fake Renamed ' });

      expect(response.status).toBe(200);
      expect(umpireOf(response.body as unknown)).toMatchObject({ id: created.id, name: 'Fake Renamed' });
      expect(response.body).not.toHaveProperty('revision');
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({ action: 'umpire.updated', changedFields: ['name'] });
      expect(JSON.stringify(entries)).not.toContain('Fake Renamed');
    });

    it('deactivates and reactivates an umpire, recording each change', async () => {
      const created = await createUmpire();

      const deactivated = await asBoard().patch(`${route}/${created.id}`).send({ active: false });
      const reactivated = await asBoard().patch(`${route}/${created.id}`).send({ active: true });

      expect(umpireOf(deactivated.body as unknown).active).toBe(false);
      expect(umpireOf(reactivated.body as unknown).active).toBe(true);
      const actions = (await auditEntriesOf(created.id)).map((entry) => [entry.action, entry.changedFields]);
      expect(actions).toEqual([
        ['umpire.created', ['name', 'active']],
        ['umpire.deactivated', ['active']],
        ['umpire.activated', ['active']],
      ]);
    });

    it('records one deactivation entry listing every field when active and the name change together', async () => {
      const created = await createUmpire();

      await asBoard().patch(`${route}/${created.id}`).send({ name: 'Fake Both', active: false }).expect(200);

      const entries = await auditEntriesOf(created.id);
      expect(entries).toHaveLength(2);
      expect(entries[1]).toMatchObject({ action: 'umpire.deactivated', changedFields: ['name', 'active'] });
    });

    it('answers 200 and records nothing when no field changes', async () => {
      const created = await createUmpire();

      const response = await asBoard().patch(`${route}/${created.id}`).send({ active: true, name: created.name });

      expect(response.body).toStrictEqual(created);
      expect(await auditEntriesOf(created.id)).toHaveLength(1);
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField for an empty body', async () => {
      const created = await createUmpire();

      const response = await asBoard().patch(`${route}/${created.id}`).send({});

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: ['name', 'active'].map((field) => ({ field, constraints: ['atLeastOneField'] })),
      });
    });

    it.each([
      [{ active: null }, 'active'],
      [{ name: null }, 'name'],
      [{ name: '  ' }, 'name'],
      [{ active: 'false' }, 'active'],
      [{ revision: 1 }, 'revision'],
      [{ leagueId: MISSING_ID }, 'leagueId'],
    ])('answers 400 VALIDATION_FAILED for %j', async (sent, field) => {
      const created = await createUmpire();

      const response = await asBoard().patch(`${route}/${created.id}`).send(sent);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [expect.objectContaining({ field }) as unknown],
      });
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asBoard().patch(`${route}/${INVALID_ID}`).send({ name: 'Fake' });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'id', constraints: ['isMongoId'] }],
      });
    });

    it('answers 404 UMPIRE_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().patch(`${route}/${MISSING_ID}`).send({ name: 'Fake' });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'UMPIRE_NOT_FOUND' });
    });

    it('answers 409 UMPIRE_NAME_TAKEN for a rename that differs only in case', async () => {
      await createUmpire({ name: 'Fake Umpire Uno' });
      const other = await createUmpire();

      const response = await asBoard().patch(`${route}/${other.id}`).send({ name: 'FAKE UMPIRE UNO' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'UMPIRE_NAME_TAKEN' });
    });
  });

  describe('DELETE /api/organizations/:organizationId/umpires/:id', () => {
    it('does not exist: it answers 404 ROUTE_NOT_FOUND like any unknown route and keeps the umpire', async () => {
      const created = await createUmpire();

      const response = await asBoard().delete(`${route}/${created.id}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'ROUTE_NOT_FOUND' });
      expect(await storedOf(created.id)).not.toBeNull();
      expect(await auditEntriesOf(created.id)).toHaveLength(1);
    });
  });
});
