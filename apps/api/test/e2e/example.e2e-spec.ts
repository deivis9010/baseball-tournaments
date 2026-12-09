import { type ExampleResponse, ORGANIZATION_STATUSES, PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import type { CreateExampleInput } from '../../src/core/example/example.types';
import { EXAMPLE_NAME_MAX_LENGTH, Example } from '../../src/core/example/schemas/example.schema';
import { OrganizationRoles } from '../../src/core/organizations/organization-roles';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { UserRecord } from '../../src/core/users/users.types';
import { buildExampleInput } from '../builders/example.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildUserInput } from '../builders/user.builder';
import { createUserWithPassword, loginAs } from '../helpers/auth-session';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const INVALID_ID = 'fake-id';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };

/**
 * A well-formed JWT signed with a fake signature. Built at runtime so no token literal lives in the
 * repo (secret scanners flag any `eyJ...` string, even a fake one).
 */
function jwtWithBadSignature(): string {
  const encode = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signature = Buffer.from('fake-signature').toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({ sub: 'fake' })}.${signature}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrows a response body to an example, failing the test when it has another shape. */
function exampleOf(body: unknown): ExampleResponse {
  if (
    !isRecord(body) ||
    typeof body.id !== 'string' ||
    typeof body.organizationId !== 'string' ||
    typeof body.name !== 'string' ||
    typeof body.createdAt !== 'string' ||
    typeof body.updatedAt !== 'string'
  ) {
    throw new Error('expected an example body');
  }
  return {
    id: body.id,
    organizationId: body.organizationId,
    name: body.name,
    ...(typeof body.description === 'string' ? { description: body.description } : {}),
    createdAt: body.createdAt,
    updatedAt: body.updatedAt,
  };
}

/** The examples route of an organization. */
function examplesOf(organizationId: string): string {
  return `/api/organizations/${organizationId}/examples`;
}

/** Requests sent with `Authorization: Bearer <token>`. */
interface Client {
  get(path: string): request.Test;
  post(path: string): request.Test;
  patch(path: string): request.Test;
  delete(path: string): request.Test;
}

describe('Examples (e2e)', () => {
  let app: NestExpressApplication;
  let exampleModel: Model<Example>;
  let organizationModel: Model<Organization>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let adminRole: string;
  let memberRole: string;
  /** Organization of the main tests; `route` is its examples route. */
  let organizationA: string;
  let organizationB: string;
  let route: string;
  let adminToken: string;
  let memberToken: string;
  let outsiderToken: string;
  let superAdminToken: string;
  let adminOfBToken: string;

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

  /** An admin of organization A: the account most tests use. */
  function asAdmin(): Client {
    return client(adminToken);
  }

  /** An access token for `user` with its current `tokenVersion`, signed like a login would. */
  async function tokenFor(user: Pick<UserRecord, 'id' | 'tokenVersion'>): Promise<string> {
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    return token;
  }

  async function createOrganizationId(): Promise<string> {
    const created = await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT);
    return created.id;
  }

  /** A new account with `role` in `organizationId`, and its token. */
  async function memberWith(role: string, organizationId: string): Promise<{ user: UserRecord; token: string }> {
    const user = await users.create(buildUserInput());
    await organizations.addMembership(organizationId, { userId: user.id, role }, SYSTEM_CONTEXT);
    return { user, token: await tokenFor(user) };
  }

  /** Creates an example in organization A through the API and returns it. */
  async function createExample(overrides: Partial<CreateExampleInput> = {}): Promise<ExampleResponse> {
    const response = await asAdmin().post(route).send(buildExampleInput(overrides)).expect(201);
    const body: unknown = response.body;
    return exampleOf(body);
  }

  beforeAll(async () => {
    app = await createTestApp();
    exampleModel = app.get<Model<Example>>(getModelToken(Example.name));
    organizationModel = app.get<Model<Organization>>(getModelToken(Organization.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // The 409 tests need the unique index on name; transactions need the collections to exist.
    await Promise.all(
      [Example.name, Organization.name, Membership.name, User.name, AuditLog.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );

    // Roles come from the registry, so the test does not depend on the league's role names.
    const roles = app.get(OrganizationRoles);
    const admin = roles.allAdminRoles()[0];
    const member = roles.allRoles().find((role) => !roles.isAdminRole(role));
    if (admin === undefined || member === undefined) throw new Error('expected an admin and a non-admin role');
    adminRole = admin;
    memberRole = member;

    organizationA = await createOrganizationId();
    organizationB = await createOrganizationId();
    route = examplesOf(organizationA);
    adminToken = (await memberWith(adminRole, organizationA)).token;
    memberToken = (await memberWith(memberRole, organizationA)).token;
    adminOfBToken = (await memberWith(adminRole, organizationB)).token;
    outsiderToken = await tokenFor(await users.create(buildUserInput()));
    superAdminToken = await tokenFor(
      await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] })),
    );
  });

  beforeEach(async () => {
    await exampleModel.deleteMany({});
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

    /** A request of `method` to the list or item route of `organizationId`, without a token. */
    function anonymous(method: (typeof routes)[number][0], target: string): request.Test {
      const server = request(app.getHttpServer());
      if (method === 'GET') return server.get(target);
      if (method === 'POST') return server.post(target);
      if (method === 'PATCH') return server.patch(target);
      return server.delete(target);
    }

    function targetOf(kind: (typeof routes)[number][1]): string {
      return kind === 'list' ? route : `${route}/${MISSING_ID}`;
    }

    it.each(routes)('answers 401 UNAUTHENTICATED to %s %s without a token', async (method, kind) => {
      const response = await anonymous(method, targetOf(kind)).send({ name: 'Fake example' });

      const body: unknown = response.body;
      expect(response.status).toBe(401);
      expect(body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it.each([
      ['another scheme', 'Basic ZmFrZTpmYWtl'],
      ['a token that is not a JWT', 'Bearer fake-token'],
      ['a JWT with a bad signature', `Bearer ${jwtWithBadSignature()}`],
    ])('answers 401 UNAUTHENTICATED for %s', async (_label, authorization) => {
      const response = await request(app.getHttpServer()).get(route).set('Authorization', authorization);

      const body: unknown = response.body;
      expect(response.status).toBe(401);
      expect(body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it('answers 401 UNAUTHENTICATED for the token of an inactive account', async () => {
      const { user } = await memberWith(adminRole, organizationA);
      const inactive = await users.setStatus(user.id, 'inactive');
      if (inactive === null) throw new Error('expected the account');

      const response = await client(await tokenFor(inactive)).get(route);

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it('answers 401 UNAUTHENTICATED for a token signed before a password change', async () => {
      const { user, token } = await memberWith(adminRole, organizationA);
      const changed = await users.setPassword(user.id, 'fake-new-password-hash', user.tokenVersion);
      if (changed === null) throw new Error('expected the account');

      const before = await client(token).get(route);
      const after = await client(await tokenFor(changed)).get(route);

      expect(before.status).toBe(401);
      expect(before.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
      expect(after.status).toBe(200);
    });

    it('answers 401 UNAUTHENTICATED for the token of an account that no longer exists', async () => {
      const token = await tokenFor({ id: new Types.ObjectId().toHexString(), tokenVersion: 0 });

      const response = await client(token).get(route);

      expect(response.status).toBe(401);
    });

    it('accepts the access token of a real login', async () => {
      const user = await createUserWithPassword(app);
      await organizations.addMembership(organizationA, { userId: user.id, role: memberRole }, SYSTEM_CONTEXT);
      const { accessToken } = await loginAs(app, user);

      const response = await client(accessToken).get(route);

      expect(response.status).toBe(200);
    });

    it('answers 403 PASSWORD_CHANGE_REQUIRED while the account must change its password', async () => {
      const user = await users.create({ ...buildUserInput(), mustChangePassword: true });
      await organizations.addMembership(organizationA, { userId: user.id, role: adminRole }, SYSTEM_CONTEXT);

      const response = await client(await tokenFor(user)).get(route);

      const body: unknown = response.body;
      expect(response.status).toBe(403);
      expect(body).toStrictEqual({ code: 'PASSWORD_CHANGE_REQUIRED' });
    });

    it.each(routes)(
      'answers 403 FORBIDDEN to %s %s for an account that is not a member of the organization',
      async (method, kind) => {
        const outsider = client(outsiderToken);
        const target = targetOf(kind);
        const test =
          method === 'GET'
            ? outsider.get(target)
            : method === 'POST'
              ? outsider.post(target)
              : method === 'PATCH'
                ? outsider.patch(target)
                : outsider.delete(target);

        const response = await test.send({ name: 'Fake example' });

        const body: unknown = response.body;
        expect(response.status).toBe(403);
        expect(body).toStrictEqual({ code: 'FORBIDDEN' });
      },
    );

    it("answers 403 FORBIDDEN to an admin of another organization naming this organization's route", async () => {
      const response = await client(adminOfBToken).post(route).send(buildExampleInput());

      expect(response.status).toBe(403);
      expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      expect(await exampleModel.countDocuments().exec()).toBe(0);
    });

    it('lets a member without an admin role read the list and one example', async () => {
      const created = await createExample();
      const member = client(memberToken);

      const list = await member.get(route);
      const one = await member.get(`${route}/${created.id}`);

      expect(list.status).toBe(200);
      expect(one.status).toBe(200);
      expect(one.body).toStrictEqual(created);
    });

    it.each(['POST', 'PATCH', 'DELETE'] as const)(
      'answers 403 FORBIDDEN to %s by a member without an admin role',
      async (method) => {
        const created = await createExample({ name: 'Fake protected example' });
        const member = client(memberToken);

        const response =
          method === 'POST'
            ? await member.post(route).send(buildExampleInput())
            : method === 'PATCH'
              ? await member.patch(`${route}/${created.id}`).send({ name: 'Fake renamed' })
              : await member.delete(`${route}/${created.id}`);

        expect(response.status).toBe(403);
        expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
        expect(await exampleModel.countDocuments().exec()).toBe(1);
        expect(await exampleModel.exists({ name: 'Fake protected example' }).exec()).not.toBeNull();
      },
    );

    it.each(['GET', 'PATCH', 'DELETE'] as const)(
      "answers 404 EXAMPLE_NOT_FOUND to %s of another organization's example through this organization's route",
      async (method) => {
        const ofB = await client(adminOfBToken).post(examplesOf(organizationB)).send(buildExampleInput()).expect(201);
        const exampleOfB = exampleOf(ofB.body as unknown);
        const target = `${route}/${exampleOfB.id}`;

        const response =
          method === 'GET'
            ? await asAdmin().get(target)
            : method === 'PATCH'
              ? await asAdmin().patch(target).send({ name: 'Fake hijacked name' })
              : await asAdmin().delete(target);

        const body: unknown = response.body;
        expect(response.status).toBe(404);
        expect(body).toStrictEqual({ code: 'EXAMPLE_NOT_FOUND' });
        const stillThere = await client(adminOfBToken).get(`${examplesOf(organizationB)}/${exampleOfB.id}`);
        expect(stillThere.body).toStrictEqual(exampleOfB);
      },
    );

    it("never lists another organization's examples", async () => {
      const ofA = await createExample();
      await client(adminOfBToken).post(examplesOf(organizationB)).send(buildExampleInput()).expect(201);

      const response = await asAdmin().get(route);

      expect(response.body).toStrictEqual({ items: [ofA], total: 1, page: 1, limit: 20 });
    });

    it('lets a super admin read and write in an organization without a membership', async () => {
      const superAdmin = client(superAdminToken);

      const created = await superAdmin.post(route).send(buildExampleInput());
      const list = await superAdmin.get(route);

      expect(created.status).toBe(201);
      expect(exampleOf(created.body as unknown).organizationId).toBe(organizationA);
      expect(list.status).toBe(200);
    });

    it('ignores a membership in an inactive organization', async () => {
      const organizationC = await createOrganizationId();
      const { token } = await memberWith(adminRole, organizationC);
      const before = await client(token).get(examplesOf(organizationC));
      await organizationModel
        .updateOne({ _id: organizationC }, { $set: { status: ORGANIZATION_STATUSES.INACTIVE } })
        .exec();

      const after = await client(token).get(examplesOf(organizationC));

      expect(before.status).toBe(200);
      expect(after.status).toBe(403);
      expect(after.body).toStrictEqual({ code: 'FORBIDDEN' });
    });

    it('answers 400 VALIDATION_FAILED on organizationId for an invalid organization id, without echoing it', async () => {
      const response = await asAdmin().get(examplesOf(INVALID_ID));

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'organizationId', constraints: ['isMongoId'] }],
      });
      expect(response.text).not.toContain(INVALID_ID);
    });

    it('keeps the health check public', async () => {
      const response = await request(app.getHttpServer()).get('/api/health');

      expect(response.status).toBe(200);
    });
  });

  describe('POST /api/organizations/:organizationId/examples', () => {
    it('answers 201 with only the public fields of the created example', async () => {
      const response = await asAdmin().post(route).send({ name: 'Fake example A', description: 'Fake description A' });

      const body: unknown = response.body;
      expect(response.status).toBe(201);
      expect(body).toStrictEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/) as unknown,
        organizationId: organizationA,
        name: 'Fake example A',
        description: 'Fake description A',
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
    });

    it('stores the name and the description trimmed', async () => {
      const response = await asAdmin()
        .post(route)
        .send({ name: '  Fake example B  ', description: ' Fake description B ' });

      const body: unknown = response.body;
      expect(exampleOf(body)).toMatchObject({ name: 'Fake example B', description: 'Fake description B' });
    });

    it('answers 201 without description and stores none when description is only spaces', async () => {
      const response = await asAdmin().post(route).send({ name: 'Fake example E', description: '  ' });

      const body: unknown = response.body;
      const stored = await exampleModel.collection.findOne({ name: 'Fake example E' });
      expect(response.status).toBe(201);
      expect(body).not.toHaveProperty('description');
      expect(stored).not.toHaveProperty('description');
    });

    it('answers 400 VALIDATION_FAILED with details.fields for an unknown field', async () => {
      const response = await asAdmin().post(route).send({ name: 'Fake example C', extra: 'fake' });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'extra', constraints: ['whitelistValidation'] }],
      });
    });

    it.each([
      ['name', { name: null }, 'isString'],
      ['description', { name: 'Fake example D', description: null }, 'isString'],
    ])('answers 400 VALIDATION_FAILED for a null %s', async (field, sent, constraint) => {
      const response = await asAdmin().post(route).send(sent);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      const { details } = expectErrorBody(body, 'VALIDATION_FAILED');
      expect(details).toEqual({
        fields: [expect.objectContaining({ field, constraints: expect.arrayContaining([constraint]) as unknown })],
      });
    });

    it('answers 400 VALIDATION_FAILED for a name of only spaces', async () => {
      const response = await asAdmin().post(route).send({ name: '    ' });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'name', constraints: ['isNotEmpty'] }],
      });
    });

    it('answers 400 VALIDATION_FAILED without echoing a name over the maximum length', async () => {
      const tooLong = `Fake-${'z'.repeat(EXAMPLE_NAME_MAX_LENGTH)}`;

      const response = await asAdmin().post(route).send({ name: tooLong });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'name', constraints: ['maxLength'] }],
      });
      expect(response.text).not.toContain(tooLong);
    });

    it('answers 409 EXAMPLE_NAME_TAKEN without echoing the duplicate name', async () => {
      await createExample({ name: 'Fake duplicate name' });

      const response = await asAdmin().post(route).send({ name: 'Fake duplicate name' });

      const body: unknown = response.body;
      expect(response.status).toBe(409);
      expect(body).toStrictEqual({ code: 'EXAMPLE_NAME_TAKEN' });
      expect(response.text).not.toContain('Fake duplicate name');
    });
  });

  describe('GET /api/organizations/:organizationId/examples', () => {
    it('answers 200 with the first page, newest first, and the default page and limit', async () => {
      const older = await createExample();
      const newer = await createExample();

      const response = await asAdmin().get(route);

      const body: unknown = response.body;
      expect(response.status).toBe(200);
      expect(body).toStrictEqual({ items: [newer, older], total: 2, page: 1, limit: 20 });
    });

    it('answers the requested page and limit', async () => {
      const oldest = await createExample();
      await createExample();
      await createExample();

      const response = await asAdmin().get(`${route}?page=3&limit=1`);

      const body: unknown = response.body;
      expect(response.status).toBe(200);
      expect(body).toStrictEqual({ items: [oldest], total: 3, page: 3, limit: 1 });
    });

    it('answers 400 VALIDATION_FAILED for a limit over the maximum', async () => {
      const response = await asAdmin().get(`${route}?limit=101`);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'limit', constraints: ['max'] }],
      });
    });

    it('answers 400 VALIDATION_FAILED for a page over the maximum', async () => {
      const response = await asAdmin().get(`${route}?page=1001`);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'page', constraints: ['max'] }],
      });
    });
  });

  describe('GET /api/organizations/:organizationId/examples/:id', () => {
    it('answers 200 with the example', async () => {
      const created = await createExample();

      const response = await asAdmin().get(`${route}/${created.id}`);

      const body: unknown = response.body;
      expect(response.status).toBe(200);
      expect(body).toStrictEqual(created);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asAdmin().get(`${route}/${INVALID_ID}`);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'id', constraints: ['isMongoId'] }],
      });
    });

    it('does not echo the rejected id', async () => {
      const response = await asAdmin().get(`${route}/${INVALID_ID}`);

      expect(response.status).toBe(400);
      expect(response.text).not.toContain(INVALID_ID);
    });

    it('answers 404 EXAMPLE_NOT_FOUND for an id that does not exist', async () => {
      const response = await asAdmin().get(`${route}/${MISSING_ID}`);

      const body: unknown = response.body;
      expect(response.status).toBe(404);
      expect(body).toStrictEqual({ code: 'EXAMPLE_NOT_FOUND' });
    });
  });

  describe('PATCH /api/organizations/:organizationId/examples/:id', () => {
    it('answers 200 with the example updated, keeping the fields not sent', async () => {
      const created = await createExample({ description: 'Fake kept description' });

      const response = await asAdmin().patch(`${route}/${created.id}`).send({ name: '  Fake renamed example ' });

      const body: unknown = response.body;
      expect(response.status).toBe(200);
      expect(exampleOf(body)).toMatchObject({
        id: created.id,
        name: 'Fake renamed example',
        description: 'Fake kept description',
        createdAt: created.createdAt,
      });
    });

    it('answers 200 without description and removes it when description is only spaces', async () => {
      const created = await createExample({ description: 'Fake removed description' });

      const response = await asAdmin().patch(`${route}/${created.id}`).send({ description: '   ' });

      const body: unknown = response.body;
      const stored = await exampleModel.collection.findOne({ name: created.name });
      expect(response.status).toBe(200);
      expect(body).not.toHaveProperty('description');
      expect(stored).not.toHaveProperty('description');
    });

    it('answers 200 renaming the example and removing its description in the same request', async () => {
      const created = await createExample({ description: 'Fake removed description' });

      const response = await asAdmin()
        .patch(`${route}/${created.id}`)
        .send({ name: 'Fake renamed example F', description: '' });

      const body: unknown = response.body;
      const stored = await exampleModel.collection.findOne({ name: 'Fake renamed example F' });
      expect(response.status).toBe(200);
      expect(exampleOf(body)).toMatchObject({ id: created.id, name: 'Fake renamed example F' });
      expect(body).not.toHaveProperty('description');
      expect(stored).not.toHaveProperty('description');
    });

    it('answers 200 for an empty description on an example that has none, as a real update', async () => {
      const creation = await asAdmin().post(route).send({ name: 'Fake example G' }).expect(201);
      const creationBody: unknown = creation.body;
      const created = exampleOf(creationBody);

      const response = await asAdmin().patch(`${route}/${created.id}`).send({ description: '' });

      const body: unknown = response.body;
      expect(response.status).toBe(200);
      expect(exampleOf(body)).toMatchObject({ id: created.id, name: created.name });
      expect(body).not.toHaveProperty('description');
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField for an empty body', async () => {
      const created = await createExample();

      const response = await asAdmin().patch(`${route}/${created.id}`).send({});

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [
          { field: 'name', constraints: ['atLeastOneField'] },
          { field: 'description', constraints: ['atLeastOneField'] },
        ],
      });
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField when no body is sent', async () => {
      const created = await createExample();

      const response = await asAdmin().patch(`${route}/${created.id}`);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [
          { field: 'name', constraints: ['atLeastOneField'] },
          { field: 'description', constraints: ['atLeastOneField'] },
        ],
      });
    });

    it('answers 400 VALIDATION_FAILED with details.fields for an unknown field', async () => {
      const created = await createExample();

      const response = await asAdmin().patch(`${route}/${created.id}`).send({ name: 'Fake name E', extra: 'fake' });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'extra', constraints: ['whitelistValidation'] }],
      });
    });

    it.each([
      ['name', { name: null }],
      ['description', { description: null }],
    ])('answers 400 VALIDATION_FAILED for a null %s', async (field, sent) => {
      const created = await createExample();

      const response = await asAdmin().patch(`${route}/${created.id}`).send(sent);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      const { details } = expectErrorBody(body, 'VALIDATION_FAILED');
      expect(details).toEqual({ fields: [expect.objectContaining({ field }) as unknown] });
    });

    it('answers 400 VALIDATION_FAILED for a name of only spaces', async () => {
      const created = await createExample();

      const response = await asAdmin().patch(`${route}/${created.id}`).send({ name: '  ' });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'name', constraints: ['isNotEmpty'] }],
      });
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asAdmin().patch(`${route}/${INVALID_ID}`).send({ name: 'Fake name' });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expectErrorBody(body, 'VALIDATION_FAILED');
    });

    it('answers 404 EXAMPLE_NOT_FOUND for an id that does not exist', async () => {
      const response = await asAdmin().patch(`${route}/${MISSING_ID}`).send({ name: 'Fake name' });

      const body: unknown = response.body;
      expect(response.status).toBe(404);
      expect(body).toStrictEqual({ code: 'EXAMPLE_NOT_FOUND' });
    });

    it('answers 409 EXAMPLE_NAME_TAKEN without echoing the name of another example', async () => {
      await createExample({ name: 'Fake taken name' });
      const other = await createExample();

      const response = await asAdmin().patch(`${route}/${other.id}`).send({ name: 'Fake taken name' });

      const body: unknown = response.body;
      expect(response.status).toBe(409);
      expect(body).toStrictEqual({ code: 'EXAMPLE_NAME_TAKEN' });
      expect(response.text).not.toContain('Fake taken name');
    });
  });

  describe('DELETE /api/organizations/:organizationId/examples/:id', () => {
    it('answers 204 with an empty body, and the example is gone', async () => {
      const created = await createExample();

      const response = await asAdmin().delete(`${route}/${created.id}`);
      const after = await asAdmin().get(`${route}/${created.id}`);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expect(after.status).toBe(404);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asAdmin().delete(`${route}/${INVALID_ID}`);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expectErrorBody(body, 'VALIDATION_FAILED');
    });

    it('answers 404 EXAMPLE_NOT_FOUND for an id that does not exist', async () => {
      const response = await asAdmin().delete(`${route}/${MISSING_ID}`);

      const body: unknown = response.body;
      expect(response.status).toBe(404);
      expect(body).toStrictEqual({ code: 'EXAMPLE_NOT_FOUND' });
    });
  });
});
