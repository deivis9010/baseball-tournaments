import { type CategoryResponse, LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { MAX_PAGE_LIMIT, PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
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
import type { CreateCategoryInput } from '../../src/modules/categories/categories.types';
import { Category } from '../../src/modules/categories/schemas/category.schema';
import { buildCategoryInput } from '../builders/category.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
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

/** Narrows a response body to a category, failing the test when it has another shape. */
function categoryOf(body: unknown): CategoryResponse {
  if (
    !isRecord(body) ||
    typeof body.id !== 'string' ||
    typeof body.leagueId !== 'string' ||
    typeof body.name !== 'string' ||
    typeof body.active !== 'boolean' ||
    typeof body.createdAt !== 'string' ||
    typeof body.updatedAt !== 'string'
  ) {
    throw new Error('expected a category body');
  }
  return {
    id: body.id,
    leagueId: body.leagueId,
    name: body.name,
    ...(typeof body.slug === 'string' ? { slug: body.slug } : {}),
    ...(typeof body.description === 'string' ? { description: body.description } : {}),
    active: body.active,
    createdAt: body.createdAt,
    updatedAt: body.updatedAt,
  };
}

function categoriesOf(organizationId: string): string {
  return `/api/organizations/${organizationId}/categories`;
}

interface Client {
  get(path: string): request.Test;
  post(path: string): request.Test;
  patch(path: string): request.Test;
  delete(path: string): request.Test;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

describe('Categories (e2e)', () => {
  let app: NestExpressApplication;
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

  async function createCategory(
    overrides: Partial<CreateCategoryInput> = {},
    target = route,
    token = boardToken,
  ): Promise<CategoryResponse> {
    const response = await client(token).post(target).send(buildCategoryInput(overrides)).expect(201);
    return categoryOf(response.body as unknown);
  }

  async function auditEntriesOf(entityId: string): Promise<Record<string, unknown>[]> {
    const entries = await auditLogModel.find({ entityId }).sort({ _id: 1 }).lean<Record<string, unknown>[]>().exec();
    return entries;
  }

  beforeAll(async () => {
    app = await createTestApp();
    categoryModel = app.get<Model<Category>>(getModelToken(Category.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // The 409 tests need the unique indexes; transactions need the collections to exist.
    await Promise.all(
      [Category.name, Organization.name, Membership.name, User.name, AuditLog.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );

    organizationA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    organizationB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    route = categoriesOf(organizationA);
    boardToken = await memberWith(LEAGUE_ROLES.BOARD, organizationA);
    scorerToken = await memberWith(LEAGUE_ROLES.SCORER, organizationA);
    boardOfBToken = await memberWith(LEAGUE_ROLES.BOARD, organizationB);
    outsiderToken = await tokenFor(await users.create(buildUserInput()));
    superAdminToken = await tokenFor(
      await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] })),
    );
  });

  beforeEach(async () => {
    await categoryModel.deleteMany({});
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
      ['DELETE', 'one'],
    ] as const;

    function targetOf(kind: 'list' | 'one'): string {
      return kind === 'list' ? route : `${route}/${MISSING_ID}`;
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

      const response = await test.send({ name: 'Fake category' });

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it.each(routes)(
      'answers 403 FORBIDDEN to %s %s for an account that is not a member of the organization',
      async (method, kind) => {
        const response = await send(client(outsiderToken), method, targetOf(kind), { name: 'Fake category' });

        expect(response.status).toBe(403);
        expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      },
    );

    it.each(['POST', 'PATCH', 'DELETE'] as const)('answers 403 FORBIDDEN to %s by a scorer', async (method) => {
      const created = await createCategory({ name: 'Fake protected' });
      const target = method === 'POST' ? route : `${route}/${created.id}`;

      const response = await send(client(scorerToken), method, target, { name: 'Fake renamed' });

      expect(response.status).toBe(403);
      expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      expect(await categoryModel.countDocuments().exec()).toBe(1);
      expect(await categoryModel.exists({ name: 'Fake protected' }).exec()).not.toBeNull();
    });

    it('lets a scorer read the list and one category', async () => {
      const created = await createCategory();

      const list = await client(scorerToken).get(route);
      const one = await client(scorerToken).get(`${route}/${created.id}`);

      expect(list.status).toBe(200);
      expect(one.body).toStrictEqual(created);
    });

    it.each(['GET', 'PATCH', 'DELETE'] as const)(
      "answers 404 CATEGORY_NOT_FOUND to %s of another league's category through this league's route",
      async (method) => {
        const ofB = await createCategory({}, categoriesOf(organizationB), boardOfBToken);

        const response = await send(asBoard(), method, `${route}/${ofB.id}`, { name: 'Fake hijacked' });

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'CATEGORY_NOT_FOUND' });
        const stillThere = await client(boardOfBToken).get(`${categoriesOf(organizationB)}/${ofB.id}`);
        expect(stillThere.body).toStrictEqual(ofB);
      },
    );

    it("never lists another league's categories", async () => {
      const ofA = await createCategory();
      await createCategory({}, categoriesOf(organizationB), boardOfBToken);

      const response = await asBoard().get(route);

      expect(response.body).toStrictEqual({ items: [ofA], total: 1, page: 1, limit: 20 });
    });

    it.each(['POST', 'PATCH', 'DELETE'] as const)(
      'answers 404 ORGANIZATION_NOT_FOUND to %s by a super admin under an organization that does not exist',
      async (method) => {
        const target = method === 'POST' ? categoriesOf(MISSING_ID) : `${categoriesOf(MISSING_ID)}/${MISSING_ID}`;

        const response = await send(client(superAdminToken), method, target, buildCategoryInput());

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'ORGANIZATION_NOT_FOUND' });
        expect(await categoryModel.countDocuments().exec()).toBe(0);
      },
    );

    it('lets a super admin write in an existing organization without a membership', async () => {
      const response = await client(superAdminToken).post(route).send(buildCategoryInput());

      expect(response.status).toBe(201);
      expect(categoryOf(response.body as unknown).leagueId).toBe(organizationA);
    });

    it('answers 400 VALIDATION_FAILED on organizationId for an invalid organization id', async () => {
      const response = await asBoard().get(categoriesOf(INVALID_ID));

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'organizationId', constraints: ['isMongoId'] }],
      });
    });
  });

  describe('POST /api/organizations/:organizationId/categories', () => {
    it('answers 201 with only the public fields, active, and records category.created without values', async () => {
      const response = await asBoard()
        .post(route)
        .send({ name: '  Fake Aluminum ', slug: 'fake-aluminum', description: 'Fake description' });

      expect(response.status).toBe(201);
      const created = categoryOf(response.body as unknown);
      expect(response.body).toStrictEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/) as unknown,
        leagueId: organizationA,
        name: 'Fake Aluminum',
        slug: 'fake-aluminum',
        description: 'Fake description',
        active: true,
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      const entries = await auditEntriesOf(created.id);
      expect(entries).toEqual([
        expect.objectContaining({
          action: 'category.created',
          entityType: 'category',
          changedFields: ['name', 'slug', 'description', 'active'],
        }),
      ]);
      expect(JSON.stringify(entries)).not.toContain('Fake Aluminum');
    });

    it('answers 201 without slug for an empty slug', async () => {
      const response = await asBoard().post(route).send({ name: 'Fake Wood', slug: ' ' });

      expect(response.status).toBe(201);
      expect(response.body).not.toHaveProperty('slug');
    });

    it('counts the name in code points: 60 emoji (120 UTF-16 units) pass the DTO and the schema and are stored', async () => {
      const name = '\u{1F600}'.repeat(60);

      const response = await asBoard().post(route).send({ name });

      expect(response.status).toBe(201);
      expect(categoryOf(response.body as unknown).name).toBe(name);
    });

    it.each([
      ['61 emoji', '\u{1F600}'.repeat(61)],
      ['30 hearts with variation selectors and one letter (61 code points)', `${'\u2764\uFE0F'.repeat(30)}x`],
    ])('answers 400 VALIDATION_FAILED with maxLength on name for %s', async (_label, name) => {
      const response = await asBoard().post(route).send({ name });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'name', constraints: ['maxLength'] }],
      });
    });

    it.each([
      [{ name: '  ' }, 'name', 'isNotEmpty'],
      [{ name: 'Fake', slug: 'Not A Slug' }, 'slug', 'matches'],
      [{ name: 'x'.repeat(61) }, 'name', 'maxLength'],
      [{ name: 'Fake', description: 'x'.repeat(301) }, 'description', 'maxLength'],
      [{ name: 'Fake', active: false }, 'active', 'whitelistValidation'],
      [{ name: 'Fake', leagueId: MISSING_ID }, 'leagueId', 'whitelistValidation'],
      [{ name: 'Fake', revision: 7 }, 'revision', 'whitelistValidation'],
    ])('answers 400 VALIDATION_FAILED for %j', async (sent, field, constraint) => {
      const response = await asBoard().post(route).send(sent);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field, constraints: [constraint] }],
      });
    });

    it('answers 409 CATEGORY_NAME_TAKEN without echoing the name', async () => {
      await createCategory({ name: 'Fake Taken' });

      const response = await asBoard().post(route).send({ name: 'Fake Taken' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'CATEGORY_NAME_TAKEN' });
      expect(response.text).not.toContain('Fake Taken');
    });

    it('answers 409 CATEGORY_SLUG_TAKEN', async () => {
      await createCategory({ slug: 'fake-taken' });

      const response = await asBoard().post(route).send({ name: 'Fake Other', slug: 'fake-taken' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'CATEGORY_SLUG_TAKEN' });
    });

    it('answers 409 CATEGORY_NAME_TAKEN for a name that differs only in case', async () => {
      await createCategory({ name: 'Fake Aluminio' });

      const response = await asBoard().post(route).send({ name: 'FAKE ALUMINIO' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'CATEGORY_NAME_TAKEN' });
    });

    it('answers 201 for a name that differs only by an accent', async () => {
      await createCategory({ name: 'Fake Aluminio' });

      const response = await asBoard().post(route).send({ name: 'Fake Alumínio' });

      expect(response.status).toBe(201);
    });

    it('answers 201 for the same name, in another case, in another league', async () => {
      await createCategory({ name: 'Fake Aluminio' });

      const response = await client(boardOfBToken).post(categoriesOf(organizationB)).send({ name: 'FAKE ALUMINIO' });

      expect(response.status).toBe(201);
    });
  });

  describe('GET /api/organizations/:organizationId/categories', () => {
    it('orders names ignoring case', async () => {
      const zeta = await createCategory({ name: 'Fake zeta' });
      const beta = await createCategory({ name: 'FAKE BETA' });
      const alfa = await createCategory({ name: 'fake alfa' });

      const response = await asBoard().get(route);

      expect(response.body).toStrictEqual({ items: [alfa, beta, zeta], total: 3, page: 1, limit: 20 });
    });

    it('answers 200 ordered by name, with the default page and limit', async () => {
      const wood = await createCategory({ name: 'Fake Wood' });
      const aluminum = await createCategory({ name: 'Fake Aluminum' });

      const response = await asBoard().get(route);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({ items: [aluminum, wood], total: 2, page: 1, limit: 20 });
    });

    it('filters by active', async () => {
      const active = await createCategory({ name: 'Fake Active' });
      const inactive = await createCategory({ name: 'Fake Inactive' });
      await asBoard().patch(`${route}/${inactive.id}`).send({ active: false }).expect(200);

      const onlyActive = await asBoard().get(`${route}?active=true`);
      const onlyInactive = await asBoard().get(`${route}?active=false&page=1&limit=5`);

      expect(onlyActive.body).toStrictEqual({ items: [active], total: 1, page: 1, limit: 20 });
      expect(onlyInactive.body).toMatchObject({ total: 1, page: 1, limit: 5 });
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

  describe('GET /api/organizations/:organizationId/categories/:id', () => {
    it('answers 200 with the category', async () => {
      const created = await createCategory();

      const response = await asBoard().get(`${route}/${created.id}`);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual(created);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asBoard().get(`${route}/${INVALID_ID}`);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('answers 404 CATEGORY_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().get(`${route}/${MISSING_ID}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'CATEGORY_NOT_FOUND' });
    });
  });

  describe('PATCH /api/organizations/:organizationId/categories/:id', () => {
    it('answers 200 with the changes and records category.updated with field names only', async () => {
      const created = await createCategory({ description: 'Fake removed' });

      const response = await asBoard()
        .patch(`${route}/${created.id}`)
        .send({ name: 'Fake Renamed', description: '', slug: created.slug });

      expect(response.status).toBe(200);
      expect(categoryOf(response.body as unknown)).toMatchObject({ id: created.id, name: 'Fake Renamed' });
      expect(response.body).not.toHaveProperty('description');
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({ action: 'category.updated', changedFields: ['name', 'description'] });
      expect(JSON.stringify(entries)).not.toContain('Fake Renamed');
    });

    it('deactivates and reactivates a category, recording each change', async () => {
      const created = await createCategory();

      const deactivated = await asBoard().patch(`${route}/${created.id}`).send({ active: false });
      const reactivated = await asBoard().patch(`${route}/${created.id}`).send({ active: true });

      expect(deactivated.status).toBe(200);
      expect(categoryOf(deactivated.body as unknown).active).toBe(false);
      expect(categoryOf(reactivated.body as unknown).active).toBe(true);
      const actions = (await auditEntriesOf(created.id)).map((entry) => [entry.action, entry.changedFields]);
      expect(actions).toEqual([
        ['category.created', ['name', 'slug', 'description', 'active']],
        ['category.deactivated', ['active']],
        ['category.activated', ['active']],
      ]);
    });

    it('records one deactivation entry listing every field when active and other fields change together', async () => {
      const created = await createCategory();

      await asBoard().patch(`${route}/${created.id}`).send({ name: 'Fake Both', active: false }).expect(200);

      const entries = await auditEntriesOf(created.id);
      expect(entries).toHaveLength(2);
      expect(entries[1]).toMatchObject({ action: 'category.deactivated', changedFields: ['name', 'active'] });
    });

    it('answers 200 and records nothing when no field changes', async () => {
      const created = await createCategory();

      const response = await asBoard().patch(`${route}/${created.id}`).send({ active: true });

      expect(response.body).toStrictEqual(created);
      expect(await auditEntriesOf(created.id)).toHaveLength(1);
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField for an empty body', async () => {
      const created = await createCategory();

      const response = await asBoard().patch(`${route}/${created.id}`).send({});

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: ['name', 'slug', 'description', 'active'].map((field) => ({
          field,
          constraints: ['atLeastOneField'],
        })),
      });
    });

    it.each([
      [{ active: null }, 'active'],
      [{ active: 'false' }, 'active'],
      [{ name: null }, 'name'],
      [{ leagueId: MISSING_ID }, 'leagueId'],
      [{ revision: 7 }, 'revision'],
    ])('answers 400 VALIDATION_FAILED for %j', async (sent, field) => {
      const created = await createCategory();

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

    it('removes the slug of two categories with an empty slug, so the partial index allows both', async () => {
      const first = await createCategory();
      const second = await createCategory();

      const firstResponse = await asBoard().patch(`${route}/${first.id}`).send({ slug: '  ' });
      const secondResponse = await asBoard().patch(`${route}/${second.id}`).send({ slug: '' });

      expect(firstResponse.status).toBe(200);
      expect(secondResponse.status).toBe(200);
      expect(secondResponse.body).not.toHaveProperty('slug');
      expect(await categoryModel.collection.countDocuments({ slug: { $exists: true } })).toBe(0);
      const entries = await auditEntriesOf(second.id);
      expect(entries[1]).toMatchObject({ action: 'category.updated', changedFields: ['slug'] });
    });

    it('answers 404 CATEGORY_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().patch(`${route}/${MISSING_ID}`).send({ name: 'Fake' });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'CATEGORY_NOT_FOUND' });
    });

    it('answers 409 CATEGORY_NAME_TAKEN and 409 CATEGORY_SLUG_TAKEN', async () => {
      const taken = await createCategory({ name: 'Fake Taken', slug: 'fake-taken' });
      const other = await createCategory();

      const byName = await asBoard().patch(`${route}/${other.id}`).send({ name: taken.name });
      const bySlug = await asBoard().patch(`${route}/${other.id}`).send({ slug: 'fake-taken' });

      expect(byName.status).toBe(409);
      expect(byName.body).toStrictEqual({ code: 'CATEGORY_NAME_TAKEN' });
      expect(bySlug.status).toBe(409);
      expect(bySlug.body).toStrictEqual({ code: 'CATEGORY_SLUG_TAKEN' });
    });

    it('answers 409 CATEGORY_NAME_TAKEN for a rename that differs only in case', async () => {
      await createCategory({ name: 'Fake Aluminio' });
      const other = await createCategory();

      const response = await asBoard().patch(`${route}/${other.id}`).send({ name: 'fake aluminio' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'CATEGORY_NAME_TAKEN' });
    });

    it('answers 200 when a category changes only the case of its own name', async () => {
      const created = await createCategory({ name: 'Fake Aluminio' });

      const response = await asBoard().patch(`${route}/${created.id}`).send({ name: 'FAKE ALUMINIO' });

      expect(response.status).toBe(200);
      expect(categoryOf(response.body as unknown).name).toBe('FAKE ALUMINIO');
    });
  });

  describe('ids in upper case', () => {
    it('reads, changes and deletes with an upper-case id, auditing the stored lower-case id', async () => {
      const created = await createCategory();
      const upper = `${route}/${created.id.toUpperCase()}`;

      const read = await asBoard().get(upper);
      const changed = await asBoard().patch(upper).send({ active: false });
      const deleted = await asBoard().delete(upper);

      expect(read.body).toStrictEqual(created);
      expect(changed.status).toBe(200);
      expect(deleted.status).toBe(204);
      const actions = (await auditEntriesOf(created.id)).map((entry) => entry.action);
      expect(actions).toEqual(['category.created', 'category.deactivated', 'category.deleted']);
    });
  });

  describe('DELETE /api/organizations/:organizationId/categories/:id', () => {
    it('answers 204 for an unused category, removes it and records category.deleted', async () => {
      const created = await createCategory();

      const response = await asBoard().delete(`${route}/${created.id}`);
      const after = await asBoard().get(`${route}/${created.id}`);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expect(after.status).toBe(404);
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({ action: 'category.deleted', entityType: 'category' });
      expect(entries[1]).not.toHaveProperty('changedFields');
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asBoard().delete(`${route}/${INVALID_ID}`);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('answers 404 CATEGORY_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().delete(`${route}/${MISSING_ID}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'CATEGORY_NOT_FOUND' });
    });
  });
});
