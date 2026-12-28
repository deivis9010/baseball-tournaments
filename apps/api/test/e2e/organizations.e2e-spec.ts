import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
import { CORE_AUDIT_ACTIONS } from '../../src/core/audit-log/audit-actions';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import type { OrganizationRecord } from '../../src/core/organizations/organizations.types';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import { buildOrganizationInput } from '../builders/organization.builder';
import {
  accessTokenFor,
  createAccount,
  createSuperAdmin,
  expectNoSecrets,
  idOf,
  registeredRoles,
  syncAdministrationCollections,
} from '../helpers/admin-fixtures';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

/** High enough that the rate limits never interfere. */
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };

describe('Organizations and memberships (e2e)', () => {
  let app: NestExpressApplication;
  let membershipModel: Model<Membership>;
  let auditLogModel: Model<AuditLog>;
  let superAdminToken: string;
  let roles: { readonly admin: string; readonly member: string };

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED, authRateLimit: UNLIMITED } });
    await syncAdministrationCollections(app);
    membershipModel = app.get<Model<Membership>>(getModelToken(Membership.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    superAdminToken = await accessTokenFor(app, await createSuperAdmin(app));
    roles = registeredRoles(app);
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  const server = (): ReturnType<NestExpressApplication['getHttpServer']> => app.getHttpServer();
  const asUser = (token: string) => ({
    get: (path: string): request.Test => request(server()).get(path).set('Authorization', `Bearer ${token}`),
    post: (path: string, body: object = {}): request.Test =>
      request(server()).post(path).set('Authorization', `Bearer ${token}`).send(body),
    patch: (path: string, body: object = {}): request.Test =>
      request(server()).patch(path).set('Authorization', `Bearer ${token}`).send(body),
    delete: (path: string): request.Test => request(server()).delete(path).set('Authorization', `Bearer ${token}`),
  });
  const membershipsOf = (organizationId: string): string => `/api/organizations/${organizationId}/memberships`;

  function createOrganization(): Promise<OrganizationRecord> {
    return app.get(OrganizationsService).createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT);
  }

  /** An account holding `role` in `organizationId`, and its access token. */
  async function memberToken(organizationId: string, role: string): Promise<string> {
    const user = await createAccount(app);
    await app.get(OrganizationsService).addMembership(organizationId, { userId: user.id, role }, SYSTEM_CONTEXT);
    return accessTokenFor(app, user);
  }

  async function membershipIn(organizationId: string): Promise<string> {
    const user = await createAccount(app);
    const membership = await app
      .get(OrganizationsService)
      .addMembership(organizationId, { userId: user.id, role: roles.member }, SYSTEM_CONTEXT);
    return membership.id;
  }

  describe('POST /api/organizations', () => {
    it('answers 201 with the new active organization and records it', async () => {
      const input = buildOrganizationInput();

      const response = await asUser(superAdminToken)
        .post('/api/organizations', { name: ` ${input.name} `, slug: input.slug })
        .set('x-request-id', 'fake-create-organization');

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ name: input.name, slug: input.slug, status: 'active' });
      expect(Object.keys(response.body as object).sort()).toEqual([
        'createdAt',
        'id',
        'name',
        'slug',
        'status',
        'updatedAt',
      ]);
      const entry = await auditLogModel.findOne({ requestId: 'fake-create-organization' }).lean().exec();
      expect(entry).toMatchObject({ action: CORE_AUDIT_ACTIONS.ORGANIZATION_CREATED });
    });

    it('rejects a slug with uppercase letters or spaces with 400 VALIDATION_FAILED', async () => {
      const response = await asUser(superAdminToken).post('/api/organizations', { name: 'Fake', slug: 'Fake League' });

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 409 ORGANIZATION_SLUG_TAKEN for a slug in use', async () => {
      const existing = await createOrganization();

      const response = await asUser(superAdminToken).post('/api/organizations', { name: 'Fake', slug: existing.slug });

      expect(response.status).toBe(409);
      expectErrorBody(response.body, 'ORGANIZATION_SLUG_TAKEN');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const response = await request(server()).post('/api/organizations').send(buildOrganizationInput());

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to an organization admin', async () => {
      const organization = await createOrganization();
      const token = await memberToken(organization.id, roles.admin);

      const response = await asUser(token).post('/api/organizations', buildOrganizationInput());

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
    });
  });

  describe('GET /api/organizations', () => {
    it('answers 200 with one page of organizations', async () => {
      await createOrganization();
      await createOrganization();

      const response = await asUser(superAdminToken).get('/api/organizations?page=1&limit=1');

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ page: 1, limit: 1 });
      const body = response.body as { items: unknown[]; total: number };
      expect(body.items).toHaveLength(1);
      expect(body.total).toBeGreaterThanOrEqual(2);
    });

    it('rejects a page above the maximum with 400 max on page', async () => {
      const response = await asUser(superAdminToken).get('/api/organizations?page=1001');

      expect(response.status).toBe(400);
      const body = expectErrorBody(response.body, 'VALIDATION_FAILED');
      expect(body.details).toEqual({ fields: [{ field: 'page', constraints: ['max'] }] });
    });

    it('rejects a limit above the maximum with 400 VALIDATION_FAILED', async () => {
      const response = await asUser(superAdminToken).get('/api/organizations?limit=101');

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const response = await request(server()).get('/api/organizations');

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to an organization admin', async () => {
      const organization = await createOrganization();
      const token = await memberToken(organization.id, roles.admin);

      const response = await asUser(token).get('/api/organizations');

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
    });
  });

  describe('PATCH /api/organizations/:organizationId', () => {
    const organizationPath = (organizationId: string): string => `/api/organizations/${organizationId}`;

    /** The `organization.updated` entries of one organization. */
    function updateEntriesOf(organizationId: string): Promise<AuditLog[]> {
      return auditLogModel
        .find({ action: CORE_AUDIT_ACTIONS.ORGANIZATION_UPDATED, entityId: new Types.ObjectId(organizationId) })
        .lean<AuditLog[]>()
        .exec();
    }

    it('answers 200 with the renamed organization and records one organization.updated with field names only', async () => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).patch(organizationPath(organization.id), {
        name: ' Fake League Norte ',
        slug: 'fake-league-norte',
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id: organization.id,
        name: 'Fake League Norte',
        slug: 'fake-league-norte',
        status: 'active',
      });
      expect(Object.keys(response.body as object).sort()).toEqual([
        'createdAt',
        'id',
        'name',
        'slug',
        'status',
        'updatedAt',
      ]);
      const entries = await updateEntriesOf(organization.id);
      expect(entries).toHaveLength(1);
      expect(entries[0]?.changedFields).toEqual(['name', 'slug']);
      expect(JSON.stringify(entries[0])).not.toContain('Fake League Norte');
    });

    it('answers 200 with the organization unchanged and records nothing for its own name and slug', async () => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).patch(organizationPath(organization.id), {
        name: organization.name,
        slug: organization.slug,
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        name: organization.name,
        slug: organization.slug,
        updatedAt: organization.updatedAt.toISOString(),
      });
      expect(await updateEntriesOf(organization.id)).toHaveLength(0);
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField on name and slug for an empty body', async () => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).patch(organizationPath(organization.id), {});

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body, 'VALIDATION_FAILED').details).toEqual({
        fields: ['name', 'slug'].map((field) => ({ field, constraints: ['atLeastOneField'] })),
      });
    });

    it.each([
      [{ name: null }, 'name', 'isString'],
      [{ slug: 'Fake_League' }, 'slug', 'matches'],
      [{ name: 'x'.repeat(121) }, 'name', 'maxLength'],
      [{ name: '\u{1F600}'.repeat(121) }, 'name', 'maxLength'],
      [{ status: 'inactive' }, 'status', 'whitelistValidation'],
    ])('answers 400 VALIDATION_FAILED for %j', async (sent, field, constraint) => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).patch(organizationPath(organization.id), sent);

      expect(response.status).toBe(400);
      const { details } = expectErrorBody(response.body, 'VALIDATION_FAILED');
      expect(details).toEqual({
        fields: [{ field, constraints: expect.arrayContaining([constraint]) as unknown }],
      });
      expect(await updateEntriesOf(organization.id)).toHaveLength(0);
    });

    it('answers 400 VALIDATION_FAILED with isMongoId for an id that is not an ObjectId', async () => {
      const response = await asUser(superAdminToken).patch(organizationPath('not-an-id'), { name: 'Fake League' });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'organizationId', constraints: ['isMongoId'] }],
      });
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const organization = await createOrganization();

      const response = await request(server())
        .patch(organizationPath(organization.id))
        .send({ name: 'Fake League Norte' });

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to an admin of the same organization and changes nothing', async () => {
      const organization = await createOrganization();
      const token = await memberToken(organization.id, roles.admin);

      const response = await asUser(token).patch(organizationPath(organization.id), { name: 'Fake League Norte' });

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
      expect(await app.get(OrganizationsService).findById(organization.id)).toMatchObject({ name: organization.name });
    });

    it('answers 404 ORGANIZATION_NOT_FOUND for an unknown id', async () => {
      const response = await asUser(superAdminToken).patch(organizationPath(new Types.ObjectId().toHexString()), {
        name: 'Fake League Norte',
      });

      expect(response.status).toBe(404);
      expectErrorBody(response.body, 'ORGANIZATION_NOT_FOUND');
    });

    it('answers 409 ORGANIZATION_SLUG_TAKEN for the slug of another organization and records nothing', async () => {
      const existing = await createOrganization();
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).patch(organizationPath(organization.id), { slug: existing.slug });

      expect(response.status).toBe(409);
      expectErrorBody(response.body, 'ORGANIZATION_SLUG_TAKEN');
      expect(await updateEntriesOf(organization.id)).toHaveLength(0);
    });

    it('updates with an upper-case id and audits the stored lower-case id', async () => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).patch(organizationPath(organization.id.toUpperCase()), {
        name: 'Fake League Sur',
      });

      expect(response.status).toBe(200);
      expect(await updateEntriesOf(organization.id)).toHaveLength(1);
    });

    it('answers 200 unchanged and records nothing for its own name and slug surrounded by spaces', async () => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).patch(organizationPath(organization.id), {
        name: `  ${organization.name}  `,
        slug: ` ${organization.slug} `,
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        name: organization.name,
        slug: organization.slug,
        updatedAt: organization.updatedAt.toISOString(),
      });
      expect(await updateEntriesOf(organization.id)).toHaveLength(0);
    });

    it('rejects its own slug in upper case with 400 matches, like the create endpoint', async () => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).patch(organizationPath(organization.id), {
        slug: organization.slug.toUpperCase(),
      });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'slug', constraints: ['matches'] }],
      });
    });

    it.each([
      [{ slug: null }, 'slug', 'isString'],
      [{ name: '   ' }, 'name', 'isNotEmpty'],
      [{ slug: 'a' }, 'slug', 'minLength'],
      [{ slug: 'a'.repeat(61) }, 'slug', 'maxLength'],
    ])('answers 400 VALIDATION_FAILED and changes nothing for %j', async (sent, field, constraint) => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).patch(organizationPath(organization.id), sent);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field, constraints: expect.arrayContaining([constraint]) as unknown }],
      });
      expect(await app.get(OrganizationsService).findById(organization.id)).toEqual(organization);
    });

    it('accepts a name of exactly 120 code points', async () => {
      const organization = await createOrganization();
      const name = '\u{1F600}'.repeat(120);

      const response = await asUser(superAdminToken).patch(organizationPath(organization.id), { name });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ name });
    });

    it('answers 403 FORBIDDEN to an admin of another organization and changes nothing', async () => {
      const organization = await createOrganization();
      const other = await createOrganization();
      const token = await memberToken(other.id, roles.admin);

      const response = await asUser(token).patch(organizationPath(organization.id), { name: 'Fake League Norte' });

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
      expect(await app.get(OrganizationsService).findById(organization.id)).toEqual(organization);
    });

    it('records one organization.updated entry per real change and none for a repeated one', async () => {
      const organization = await createOrganization();
      const admin = asUser(superAdminToken);

      await admin.patch(organizationPath(organization.id), { name: 'Fake League Este' }).expect(200);
      await admin.patch(organizationPath(organization.id), { name: 'Fake League Este' }).expect(200);
      await admin.patch(organizationPath(organization.id), { slug: 'fake-league-este' }).expect(200);

      const entries = await updateEntriesOf(organization.id);
      expect(entries.map((entry) => entry.changedFields)).toEqual([['name'], ['slug']]);
    });

    it('lets only one of two concurrent renames to the same new slug win', async () => {
      const first = await createOrganization();
      const second = await createOrganization();
      const slug = `fake-league-race-${new Types.ObjectId().toHexString()}`;

      const responses = await Promise.all([
        asUser(superAdminToken).patch(organizationPath(first.id), { slug }),
        asUser(superAdminToken).patch(organizationPath(second.id), { slug }),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
      const entries = [...(await updateEntriesOf(first.id)), ...(await updateEntriesOf(second.id))];
      expect(entries).toHaveLength(1);
    });
  });

  describe('POST /api/organizations/:organizationId/memberships', () => {
    it('answers 201 with the membership, scope included, and records it', async () => {
      const organization = await createOrganization();
      const user = await createAccount(app);
      const scope = { type: 'team', id: new Types.ObjectId().toHexString() };

      const response = await asUser(superAdminToken)
        .post(membershipsOf(organization.id), { userId: user.id, role: roles.member, scope })
        .set('x-request-id', 'fake-add-membership');

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        userId: user.id,
        organizationId: organization.id,
        role: roles.member,
        scope,
      });
      expectNoSecrets(response.body);
      const entry = await auditLogModel.findOne({ requestId: 'fake-add-membership' }).lean().exec();
      expect(entry).toMatchObject({ action: CORE_AUDIT_ACTIONS.MEMBERSHIP_CREATED });
    });

    it('rejects a role the app did not register with 400 isOrganizationRole on role', async () => {
      const organization = await createOrganization();
      const user = await createAccount(app);

      const response = await asUser(superAdminToken).post(membershipsOf(organization.id), {
        userId: user.id,
        role: 'superAdmin',
      });

      expect(response.status).toBe(400);
      const body = expectErrorBody(response.body, 'VALIDATION_FAILED');
      expect(body.details).toEqual({ fields: [{ field: 'role', constraints: ['isOrganizationRole'] }] });
    });

    it('rejects an unknown key inside the scope with 400 VALIDATION_FAILED', async () => {
      const organization = await createOrganization();
      const user = await createAccount(app);

      const response = await asUser(superAdminToken).post(membershipsOf(organization.id), {
        userId: user.id,
        role: roles.member,
        scope: { type: 'team', id: 'fake-team', extra: true },
      });

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('rejects an organization id that is not an ObjectId with 400 VALIDATION_FAILED', async () => {
      const user = await createAccount(app);

      const response = await asUser(superAdminToken).post(membershipsOf('not-an-id'), {
        userId: user.id,
        role: roles.member,
      });

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 404 ORGANIZATION_NOT_FOUND for an unknown organization', async () => {
      const user = await createAccount(app);

      const response = await asUser(superAdminToken).post(membershipsOf(new Types.ObjectId().toHexString()), {
        userId: user.id,
        role: roles.member,
      });

      expect(response.status).toBe(404);
      expectErrorBody(response.body, 'ORGANIZATION_NOT_FOUND');
    });

    it('answers 404 USER_NOT_FOUND for an unknown account', async () => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).post(membershipsOf(organization.id), {
        userId: new Types.ObjectId().toHexString(),
        role: roles.member,
      });

      expect(response.status).toBe(404);
      expectErrorBody(response.body, 'USER_NOT_FOUND');
    });

    it('answers 409 USER_INACTIVE for a deactivated account and stores no membership', async () => {
      const organization = await createOrganization();
      const user = await createAccount(app);
      await app.get(UsersRepository).setStatus(user.id, 'inactive');

      const response = await asUser(superAdminToken).post(membershipsOf(organization.id), {
        userId: user.id,
        role: roles.member,
      });

      expect(response.status).toBe(409);
      expectErrorBody(response.body, 'USER_INACTIVE');
      expect(await membershipModel.countDocuments({ userId: user.id }).exec()).toBe(0);
    });

    it('records no audit entry when it refuses a deactivated account', async () => {
      const organization = await createOrganization();
      const user = await createAccount(app);
      await app.get(UsersRepository).setStatus(user.id, 'inactive');
      const entriesBefore = await auditLogModel.countDocuments().exec();

      await asUser(superAdminToken)
        .post(membershipsOf(organization.id), { userId: user.id, role: roles.member })
        .expect(409);

      expect(await auditLogModel.countDocuments().exec()).toBe(entriesBefore);
    });

    it('answers 409 USER_INACTIVE, not MEMBERSHIP_EXISTS, for a deactivated account that already holds the role', async () => {
      const organization = await createOrganization();
      const user = await createAccount(app);
      const body = { userId: user.id, role: roles.member };
      await asUser(superAdminToken).post(membershipsOf(organization.id), body).expect(201);
      await app.get(UsersRepository).setStatus(user.id, 'inactive');

      const response = await asUser(superAdminToken).post(membershipsOf(organization.id), body);

      expect(response.status).toBe(409);
      expectErrorBody(response.body, 'USER_INACTIVE');
    });

    it('answers 409 MEMBERSHIP_EXISTS for the same account, role and scope', async () => {
      const organization = await createOrganization();
      const user = await createAccount(app);
      const body = { userId: user.id, role: roles.member };
      await asUser(superAdminToken).post(membershipsOf(organization.id), body).expect(201);

      const response = await asUser(superAdminToken).post(membershipsOf(organization.id), body);

      expect(response.status).toBe(409);
      expectErrorBody(response.body, 'MEMBERSHIP_EXISTS');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const organization = await createOrganization();

      const response = await request(server()).post(membershipsOf(organization.id)).send({});

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to an admin of the same organization (granting roles is platform administration)', async () => {
      const organization = await createOrganization();
      const token = await memberToken(organization.id, roles.admin);
      const user = await createAccount(app);

      const response = await asUser(token).post(membershipsOf(organization.id), { userId: user.id, role: roles.admin });

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
      expect(await membershipModel.countDocuments({ userId: user.id }).exec()).toBe(0);
    });
  });

  describe('DELETE /api/organizations/:organizationId/memberships/:membershipId', () => {
    it('answers 204 and removes the membership', async () => {
      const organization = await createOrganization();
      const membershipId = await membershipIn(organization.id);

      const response = await asUser(superAdminToken).delete(`${membershipsOf(organization.id)}/${membershipId}`);

      expect(response.status).toBe(204);
      expect(await membershipModel.findById(membershipId).exec()).toBeNull();
    });

    it('answers 404 MEMBERSHIP_NOT_FOUND for a membership of another organization and keeps it', async () => {
      const organization = await createOrganization();
      const other = await createOrganization();
      const membershipId = await membershipIn(other.id);

      const response = await asUser(superAdminToken).delete(`${membershipsOf(organization.id)}/${membershipId}`);

      expect(response.status).toBe(404);
      expectErrorBody(response.body, 'MEMBERSHIP_NOT_FOUND');
      expect(await membershipModel.findById(membershipId).exec()).not.toBeNull();
    });

    it('rejects a membership id that is not an ObjectId with 400 VALIDATION_FAILED', async () => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).delete(`${membershipsOf(organization.id)}/not-an-id`);

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const organization = await createOrganization();
      const membershipId = await membershipIn(organization.id);

      const response = await request(server()).delete(`${membershipsOf(organization.id)}/${membershipId}`);

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to an admin of the organization', async () => {
      const organization = await createOrganization();
      const token = await memberToken(organization.id, roles.admin);
      const membershipId = await membershipIn(organization.id);

      const response = await asUser(token).delete(`${membershipsOf(organization.id)}/${membershipId}`);

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
    });
  });

  describe('GET /api/organizations/:organizationId/memberships', () => {
    it('answers 200 to an admin of the organization with only its memberships', async () => {
      const organization = await createOrganization();
      const other = await createOrganization();
      const token = await memberToken(organization.id, roles.admin);
      const ownId = await membershipIn(organization.id);
      await membershipIn(other.id);

      const response = await asUser(token).get(membershipsOf(organization.id));

      expect(response.status).toBe(200);
      const body = response.body as { items: unknown[]; total: number };
      expect(body.total).toBe(2);
      expect(body.items.map(idOf)).toContain(ownId);
      expect(body.items.every((item) => (item as { organizationId: unknown }).organizationId === organization.id)).toBe(
        true,
      );
      expectNoSecrets(response.body);
    });

    it('answers 200 to a super admin', async () => {
      const organization = await createOrganization();
      await membershipIn(organization.id);

      const response = await asUser(superAdminToken).get(membershipsOf(organization.id));

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ total: 1, page: 1, limit: 20 });
    });

    it('answers 404 ORGANIZATION_NOT_FOUND to a super admin for an unknown organization', async () => {
      const response = await asUser(superAdminToken).get(membershipsOf(new Types.ObjectId().toHexString()));

      expect(response.status).toBe(404);
      expectErrorBody(response.body, 'ORGANIZATION_NOT_FOUND');
    });

    it('rejects a page above the maximum with 400 max on page', async () => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).get(`${membershipsOf(organization.id)}?page=1001`);

      expect(response.status).toBe(400);
      const body = expectErrorBody(response.body, 'VALIDATION_FAILED');
      expect(body.details).toEqual({ fields: [{ field: 'page', constraints: ['max'] }] });
    });

    it('rejects a page that is not a positive integer with 400 VALIDATION_FAILED', async () => {
      const organization = await createOrganization();

      const response = await asUser(superAdminToken).get(`${membershipsOf(organization.id)}?page=0`);

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const organization = await createOrganization();

      const response = await request(server()).get(membershipsOf(organization.id));

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to a member without an admin role', async () => {
      const organization = await createOrganization();
      const token = await memberToken(organization.id, roles.member);

      const response = await asUser(token).get(membershipsOf(organization.id));

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
    });

    it('answers 403 FORBIDDEN to an admin of another organization', async () => {
      const organization = await createOrganization();
      const other = await createOrganization();
      const token = await memberToken(other.id, roles.admin);

      const response = await asUser(token).get(membershipsOf(organization.id));

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
    });
  });

  describe('GET /api/organizations/:organizationId/members', () => {
    const membersOf = (organizationId: string): string => `/api/organizations/${organizationId}/members`;

    it('answers 200 to a super admin with the memberships of the organization and their accounts, not cached', async () => {
      const organization = await createOrganization();
      const other = await createOrganization();
      const named = await createAccount(app, { email: 'member-e2e1@example.test', displayName: 'Fake Ana' });
      const inactive = await createAccount(app, { email: 'member-e2e2@example.test' });
      const service = app.get(OrganizationsService);
      const first = await service.addMembership(
        organization.id,
        { userId: named.id, role: roles.admin },
        SYSTEM_CONTEXT,
      );
      await service.addMembership(organization.id, { userId: inactive.id, role: roles.member }, SYSTEM_CONTEXT);
      await service.addMembership(other.id, { userId: named.id, role: roles.member }, SYSTEM_CONTEXT);
      // Deactivated after getting its role: a deactivated account cannot get a new one.
      await app.get(UsersRepository).setStatus(inactive.id, 'inactive');

      const response = await asUser(superAdminToken).get(membersOf(organization.id.toUpperCase()));

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({ total: 2, page: 1, limit: 20 });
      const body = response.body as { items: Record<string, unknown>[] };
      expect(body.items[0]).toEqual({
        id: first.id,
        userId: named.id,
        organizationId: organization.id,
        role: roles.admin,
        createdAt: first.createdAt.toISOString(),
        account: { email: 'member-e2e1@example.test', displayName: 'Fake Ana', active: true },
      });
      expect(body.items[1]).toMatchObject({
        userId: inactive.id,
        account: { email: 'member-e2e2@example.test', active: false },
      });
      expectNoSecrets(response.body);
    });

    it('answers 404 ORGANIZATION_NOT_FOUND for an unknown organization', async () => {
      const response = await asUser(superAdminToken).get(membersOf(new Types.ObjectId().toHexString()));

      expect(response.status).toBe(404);
      expectErrorBody(response.body, 'ORGANIZATION_NOT_FOUND');
    });

    it('rejects an organization id that is not an ObjectId with 400 VALIDATION_FAILED', async () => {
      const response = await asUser(superAdminToken).get(membersOf('not-an-id'));

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const organization = await createOrganization();

      const response = await request(server()).get(membersOf(organization.id));

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to an admin of the same organization (the board never sees the emails)', async () => {
      const organization = await createOrganization();
      const token = await memberToken(organization.id, roles.admin);

      const response = await asUser(token).get(membersOf(organization.id));

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
      expect(JSON.stringify(response.body)).not.toContain('@example.test');
    });

    it('answers 403 FORBIDDEN to a member without an admin role', async () => {
      const organization = await createOrganization();
      const token = await memberToken(organization.id, roles.member);

      const response = await asUser(token).get(membersOf(organization.id));

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
    });
  });
});
