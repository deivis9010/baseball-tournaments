import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
import { Clock } from '../../src/common/time/clock';
import { CORE_AUDIT_ACTIONS } from '../../src/core/audit-log/audit-actions';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { PASSWORD_SETUP_LINK_TTL_MS, PasswordSetupService } from '../../src/core/auth/password-setup.service';
import { PasswordSetupToken } from '../../src/core/auth/schemas/password-setup-token.schema';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { User, type UserStored } from '../../src/core/users/schemas/user.schema';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildUserInput } from '../builders/user.builder';
import {
  accessTokenFor,
  createAccount,
  createSuperAdmin,
  expectNoSecrets,
  idOf,
  registeredRoles,
  setupTokenOf,
  syncAdministrationCollections,
} from '../helpers/admin-fixtures';
import { createUserWithPassword, FAKE_PASSWORD, loginAs, refreshWith } from '../helpers/auth-session';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';
import { FakeClock } from '../helpers/fake-clock';

/** High enough that the rate limits never interfere. */
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };
const NEW_PASSWORD = 'fake-new-password-for-tests-3';
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };

describe('User administration (e2e)', () => {
  let app: NestExpressApplication;
  let clock: FakeClock;
  let userModel: Model<User>;
  let tokenModel: Model<PasswordSetupToken>;
  let auditLogModel: Model<AuditLog>;
  let superAdminToken: string;
  let superAdminId: string;

  beforeAll(async () => {
    // Starts at the real time: the TTL indexes work with the real clock.
    clock = new FakeClock(new Date());
    app = await createTestApp({
      config: { rateLimit: UNLIMITED, authRateLimit: UNLIMITED },
      providers: [{ provide: Clock, useValue: clock }],
    });
    await syncAdministrationCollections(app);
    userModel = app.get<Model<User>>(getModelToken(User.name));
    tokenModel = app.get<Model<PasswordSetupToken>>(getModelToken(PasswordSetupToken.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    const superAdmin = await createSuperAdmin(app);
    superAdminId = superAdmin.id;
    superAdminToken = await accessTokenFor(app, superAdmin);
  });

  beforeEach(() => {
    clock.set(new Date());
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  const server = (): ReturnType<NestExpressApplication['getHttpServer']> => app.getHttpServer();
  const createUser = (token: string, body: object): request.Test =>
    request(server()).post('/api/users').set('Authorization', `Bearer ${token}`).send(body);
  const setStatus = (token: string, id: string, body: object): request.Test =>
    request(server()).patch(`/api/users/${id}/status`).set('Authorization', `Bearer ${token}`).send(body);
  const createResetLink = (token: string, id: string): request.Test =>
    request(server()).post(`/api/users/${id}/password-setup-links`).set('Authorization', `Bearer ${token}`);
  const resetPassword = (token: string, newPassword: string = NEW_PASSWORD): request.Test =>
    request(server()).post('/api/auth/password-reset').send({ token, newPassword });

  /** An organization admin: the strongest account that is still not a super admin. */
  async function organizationAdminToken(): Promise<string> {
    const admin = await createAccount(app);
    const organizations = app.get(OrganizationsService);
    const organization = await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT);
    await organizations.addMembership(
      organization.id,
      { userId: admin.id, role: registeredRoles(app).admin },
      SYSTEM_CONTEXT,
    );
    return accessTokenFor(app, admin);
  }

  describe('POST /api/users', () => {
    it('answers 201 with the account and a one-use invitation link, without any secret', async () => {
      const input = buildUserInput();

      const response = await createUser(superAdminToken, {
        email: ` ${input.email.toUpperCase()} `,
        displayName: 'Fake',
      });

      expect(response.status).toBe(201);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({
        user: {
          email: input.email,
          displayName: 'Fake',
          status: 'active',
          platformRoles: [],
          mustChangePassword: false,
        },
        setupLink: { expiresAt: new Date(clock.now().getTime() + PASSWORD_SETUP_LINK_TTL_MS).toISOString() },
      });
      expect(setupTokenOf(response.body)).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expectNoSecrets(response.body);
    });

    it('stores the account without a password and only the hash of the invite token', async () => {
      const response = await createUser(superAdminToken, { email: buildUserInput().email }).expect(201);
      const token = setupTokenOf(response.body);
      const userId = idOf((response.body as { user: unknown }).user);

      const stored = await userModel.findById(userId).select('+passwordHash').lean().exec();
      const links = await tokenModel.find({ userId }).lean().exec();

      expect(stored?.passwordHash).toBeUndefined();
      expect(links).toHaveLength(1);
      expect(links[0]?.purpose).toBe('invite');
      expect(links[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(links)).not.toContain(token);
    });

    it('records the creation and the link, with the super admin as actor and no email or token', async () => {
      const email = buildUserInput().email;

      const response = await createUser(superAdminToken, { email }).set('x-request-id', 'fake-create-user').expect(201);

      const entries = await auditLogModel.find({ requestId: 'fake-create-user' }).sort({ _id: 1 }).lean().exec();
      expect(entries.map((entry) => entry.action)).toEqual([
        CORE_AUDIT_ACTIONS.USER_CREATED,
        CORE_AUDIT_ACTIONS.USER_PASSWORD_SETUP_LINK_CREATED,
      ]);
      expect(entries[1]).toMatchObject({ reason: 'invite', entityType: 'user' });
      expect(entries.every((entry) => entry.actorId?.toHexString() === superAdminId)).toBe(true);
      const serialized = JSON.stringify(entries);
      expect(serialized).not.toContain(email);
      expect(serialized).not.toContain(setupTokenOf(response.body));
    });

    it('rejects an invalid email with 400 VALIDATION_FAILED', async () => {
      const response = await createUser(superAdminToken, { email: 'not-an-email' });

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('rejects platform roles in the body with 400 VALIDATION_FAILED (no escalation through creation)', async () => {
      const response = await createUser(superAdminToken, {
        email: buildUserInput().email,
        platformRoles: ['superAdmin'],
      });

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 409 USER_EMAIL_TAKEN for an email that exists in another case', async () => {
      const existing = await createAccount(app);

      const response = await createUser(superAdminToken, { email: existing.email.toUpperCase() });

      expect(response.status).toBe(409);
      expectErrorBody(response.body, 'USER_EMAIL_TAKEN');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const response = await request(server()).post('/api/users').send({ email: buildUserInput().email });

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to an organization admin', async () => {
      const response = await createUser(await organizationAdminToken(), { email: buildUserInput().email });

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
    });
  });

  describe('GET /api/users', () => {
    const listUsers = (token: string, query: Record<string, string>): request.Test =>
      request(server()).get('/api/users').query(query).set('Authorization', `Bearer ${token}`);

    function emailsOf(body: unknown): string[] {
      const { items } = body as { items: { email: string }[] };
      return items.map((item) => item.email);
    }

    it('answers 200 with only the accounts whose email starts with the prefix, without secrets', async () => {
      await createAccount(app, { email: 'ana.list@example.test' });
      await createAccount(app, { email: 'ANAbel.list@example.test' });
      await createAccount(app, { email: 'mariana.list@example.test' });

      const response = await listUsers(superAdminToken, { page: '1', limit: '20', email: 'AnA' });

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({ page: 1, limit: 20 });
      const emails = emailsOf(response.body);
      expect(emails).toEqual(expect.arrayContaining(['ana.list@example.test', 'anabel.list@example.test']));
      expect(emails.every((email) => email.startsWith('ana'))).toBe(true);
      expect((response.body as { total: number }).total).toBe(emails.length);
      expectNoSecrets(response.body);
    });

    it('lists every account sorted by email without a prefix, including inactive ones', async () => {
      const inactive = await createAccount(app);
      await setStatus(superAdminToken, inactive.id, { status: 'inactive' }).expect(200);

      const response = await listUsers(superAdminToken, { limit: '100' });

      expect(response.status).toBe(200);
      const emails = emailsOf(response.body);
      expect(emails).toContain(inactive.email);
      expect(emails).toEqual([...emails].sort());
    });

    it.each(['.*', 'a+', '[a-z]'])('searches %p literally', async (email) => {
      const response = await listUsers(superAdminToken, { email });

      expect(response.status).toBe(200);
      expect(emailsOf(response.body)).toEqual([]);
    });

    it.each<{ field: string; query: Record<string, string> }>([
      { field: 'email', query: { email: 'a'.repeat(255) } },
      { field: 'limit', query: { limit: '0' } },
      { field: 'limit', query: { limit: '101' } },
    ])('rejects an invalid $field with 400 VALIDATION_FAILED', async ({ field, query }) => {
      const response = await listUsers(superAdminToken, query);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [expect.objectContaining({ field }) as unknown],
      });
    });

    it('rejects an operator in the email (email[$ne]) with 400 VALIDATION_FAILED', async () => {
      const response = await request(server())
        .get('/api/users?email[$ne]=x')
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it.each([
      'email[$regex]=.*',
      'email[$regex]=.*&email[$options]=i',
      'email[$gt]=',
      'email[]=a&email[]=b',
      'email=a&email=b',
    ])('rejects the crafted query %p with 400 VALIDATION_FAILED, never as an operator', async (query) => {
      const existing = await createAccount(app);

      const response = await request(server())
        .get(`/api/users?${query}`)
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(response.status).toBe(400);
      expect(response.headers['cache-control']).toBe('no-store');
      expectErrorBody(response.body, 'VALIDATION_FAILED');
      expect(JSON.stringify(response.body)).not.toContain(existing.email);
    });

    it('marks the 400, 401 and 403 answers as no-store', async () => {
      const invalid = await listUsers(superAdminToken, { limit: '0' });
      const unauthenticated = await request(server()).get('/api/users');
      const forbidden = await listUsers(await organizationAdminToken(), {});

      expect([invalid.status, unauthenticated.status, forbidden.status]).toEqual([400, 401, 403]);
      for (const response of [invalid, unauthenticated, forbidden]) {
        expect(response.headers['cache-control']).toBe('no-store');
      }
    });

    it('answers no account to a prefix whose escape characters would widen a pattern', async () => {
      await createAccount(app, { email: 'escape.check@example.test' });

      const responses = await Promise.all(
        ['e.', 'e.*', '\\w', 'escape|x', '(?:escape)'].map((email) => listUsers(superAdminToken, { email })),
      );

      expect(responses.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
      for (const response of responses) expect(emailsOf(response.body)).not.toContain('escape.check@example.test');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const response = await request(server()).get('/api/users');

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to an organization admin (the board)', async () => {
      const response = await listUsers(await organizationAdminToken(), {});

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
    });
  });

  describe('PATCH /api/users/:id/status', () => {
    it('deactivates an account: 200 with the account, and its access and refresh tokens die', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);

      const response = await setStatus(superAdminToken, user.id, { status: 'inactive' });
      const me = await request(server()).get('/api/me').set('Authorization', `Bearer ${session.accessToken}`);
      const refresh = await refreshWith(app, session.refreshToken);
      const login = await request(server())
        .post('/api/auth/login')
        .send({ email: user.email, password: FAKE_PASSWORD });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: user.id, status: 'inactive' });
      expectNoSecrets(response.body);
      expect(me.status).toBe(401);
      expect(refresh.status).toBe(401);
      expect(login.status).toBe(401);
    });

    it('deletes the unused setup links of a deactivated account', async () => {
      const created = await createUser(superAdminToken, { email: buildUserInput().email }).expect(201);
      const userId = idOf((created.body as { user: unknown }).user);

      await setStatus(superAdminToken, userId, { status: 'inactive' }).expect(200);
      await setStatus(superAdminToken, userId, { status: 'active' }).expect(200);
      const reset = await resetPassword(setupTokenOf(created.body));

      expect(reset.status).toBe(400);
      expectErrorBody(reset.body, 'PASSWORD_SETUP_TOKEN_INVALID');
    });

    it('activates an account again so it can sign in, and records both changes', async () => {
      const user = await createUserWithPassword(app);
      await setStatus(superAdminToken, user.id, { status: 'inactive' })
        .set('x-request-id', 'fake-deactivate')
        .expect(200);

      const response = await setStatus(superAdminToken, user.id, { status: 'active' }).set(
        'x-request-id',
        'fake-activate',
      );
      const login = await request(server())
        .post('/api/auth/login')
        .send({ email: user.email, password: FAKE_PASSWORD });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ status: 'active' });
      expect(login.status).toBe(200);
      const deactivated = await auditLogModel.findOne({ requestId: 'fake-deactivate' }).lean().exec();
      const activated = await auditLogModel.findOne({ requestId: 'fake-activate' }).lean().exec();
      expect(deactivated).toMatchObject({ action: CORE_AUDIT_ACTIONS.USER_DEACTIVATED, changedFields: ['status'] });
      expect(activated).toMatchObject({ action: CORE_AUDIT_ACTIONS.USER_ACTIVATED, changedFields: ['status'] });
    });

    it('answers 200 to deactivating an inactive account without bumping tokenVersion, revoking or auditing', async () => {
      const user = await createUserWithPassword(app);
      await setStatus(superAdminToken, user.id, { status: 'inactive' }).expect(200);
      const before = await userModel.findById(user.id).lean<UserStored>().exec();

      const response = await setStatus(superAdminToken, user.id, { status: 'inactive' }).set(
        'x-request-id',
        'fake-noop-inactive',
      );

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: user.id, status: 'inactive' });
      const after = await userModel.findById(user.id).lean<UserStored>().exec();
      expect(after?.tokenVersion).toBe(before?.tokenVersion);
      expect(after?.updatedAt).toEqual(before?.updatedAt);
      expect(await auditLogModel.countDocuments({ requestId: 'fake-noop-inactive' }).exec()).toBe(0);
    });

    it('answers 200 to activating an active account without any write or audit, keeping its sessions', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);

      const response = await setStatus(superAdminToken, user.id, { status: 'active' }).set(
        'x-request-id',
        'fake-noop-active',
      );
      const refresh = await refreshWith(app, session.refreshToken);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: user.id, status: 'active' });
      expect((await userModel.findById(user.id).lean().exec())?.tokenVersion).toBe(user.tokenVersion);
      expect(await auditLogModel.countDocuments({ requestId: 'fake-noop-active' }).exec()).toBe(0);
      expect(refresh.status).toBe(200);
    });

    it('rejects an unknown status with 400 VALIDATION_FAILED', async () => {
      const user = await createAccount(app);

      const response = await setStatus(superAdminToken, user.id, { status: 'deleted' });

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('rejects an id that is not an ObjectId with 400 VALIDATION_FAILED', async () => {
      const response = await setStatus(superAdminToken, 'not-an-id', { status: 'inactive' });

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 404 USER_NOT_FOUND for an unknown account', async () => {
      const response = await setStatus(superAdminToken, new Types.ObjectId().toHexString(), { status: 'inactive' });

      expect(response.status).toBe(404);
      expectErrorBody(response.body, 'USER_NOT_FOUND');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const user = await createAccount(app);

      const response = await request(server()).patch(`/api/users/${user.id}/status`).send({ status: 'inactive' });

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to an organization admin and leaves the account active', async () => {
      const user = await createAccount(app);

      const response = await setStatus(await organizationAdminToken(), user.id, { status: 'inactive' });

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
      expect((await userModel.findById(user.id).lean().exec())?.status).toBe('active');
    });
  });

  describe('PATCH /api/users/:id/status (last active super admin)', () => {
    it('answers 409 LAST_SUPER_ADMIN to the only active super admin deactivating itself, which stays active', async () => {
      const response = await setStatus(superAdminToken, superAdminId, { status: 'inactive' });
      const me = await request(server()).get('/api/me').set('Authorization', `Bearer ${superAdminToken}`);

      expect(response.status).toBe(409);
      expectErrorBody(response.body, 'LAST_SUPER_ADMIN');
      expect((await userModel.findById(superAdminId).lean().exec())?.status).toBe('active');
      expect(me.status).toBe(200);
    });

    it('records the refusal as user.statusChange.failed with reason lastSuperAdmin, kept without expiry', async () => {
      await setStatus(superAdminToken, superAdminId, { status: 'inactive' })
        .set('x-request-id', 'fake-last-super-admin')
        .expect(409);

      const entries = await auditLogModel.find({ requestId: 'fake-last-super-admin' }).lean().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: CORE_AUDIT_ACTIONS.USER_STATUS_CHANGE_FAILED,
        actorType: 'user',
        entityType: 'user',
        reason: 'lastSuperAdmin',
      });
      expect(entries[0]?.actorId?.toHexString()).toBe(superAdminId);
      expect(entries[0]?.entityId?.toHexString()).toBe(superAdminId);
      expect(entries[0]?.expiresAt).toBeUndefined();
    });

    it('deactivates a super admin while another active one remains, then refuses the last one', async () => {
      const other = await createSuperAdmin(app);

      const first = await setStatus(superAdminToken, other.id, { status: 'inactive' });
      const last = await setStatus(superAdminToken, superAdminId, { status: 'inactive' });

      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({ id: other.id, status: 'inactive' });
      expect(last.status).toBe(409);
      expectErrorBody(last.body, 'LAST_SUPER_ADMIN');
    });
  });

  describe('POST /api/users/:id/password-setup-links', () => {
    it('answers 201 with a reset link that sets the password; the earlier links stop working', async () => {
      const created = await createUser(superAdminToken, { email: buildUserInput().email }).expect(201);
      const userId = idOf((created.body as { user: unknown }).user);
      const first = await createResetLink(superAdminToken, userId).expect(201);

      const response = await createResetLink(superAdminToken, userId);
      const withInvite = await resetPassword(setupTokenOf(created.body));
      const withFirst = await resetPassword(setupTokenOf(first.body));
      const withLatest = await resetPassword(setupTokenOf(response.body));

      expect(response.status).toBe(201);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(Object.keys(response.body as object).sort()).toEqual(['expiresAt', 'token']);
      expect(withInvite.status).toBe(400);
      expect(withFirst.status).toBe(400);
      expect(withLatest.status).toBe(204);
    });

    it('records the link with the reason reset, never the token', async () => {
      const user = await createAccount(app);

      const response = await createResetLink(superAdminToken, user.id)
        .set('x-request-id', 'fake-reset-link')
        .expect(201);

      const entries = await auditLogModel.find({ requestId: 'fake-reset-link' }).lean().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: CORE_AUDIT_ACTIONS.USER_PASSWORD_SETUP_LINK_CREATED,
        reason: 'reset',
      });
      expect(JSON.stringify(entries)).not.toContain(setupTokenOf(response.body));
    });

    it('answers 409 USER_INACTIVE for an inactive account, without a token, an audit entry or voiding links', async () => {
      const user = await createAccount(app);
      await setStatus(superAdminToken, user.id, { status: 'inactive' }).expect(200);
      // A link left from before, made directly: the API no longer makes one for this account.
      await app.get(PasswordSetupService).issue(user.id, 'reset');

      const response = await createResetLink(superAdminToken, user.id).set('x-request-id', 'fake-inactive-link');

      expect(response.status).toBe(409);
      expectErrorBody(response.body, 'USER_INACTIVE');
      expect(await tokenModel.countDocuments({ userId: user.id }).exec()).toBe(1);
      expect(await auditLogModel.countDocuments({ requestId: 'fake-inactive-link' }).exec()).toBe(0);
    });

    it('answers 201 again once the account is reactivated', async () => {
      const user = await createAccount(app);
      await setStatus(superAdminToken, user.id, { status: 'inactive' }).expect(200);
      await setStatus(superAdminToken, user.id, { status: 'active' }).expect(200);

      const response = await createResetLink(superAdminToken, user.id);

      expect(response.status).toBe(201);
      expect(setupTokenOf(response.body)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('answers 404 USER_NOT_FOUND for an unknown account', async () => {
      const response = await createResetLink(superAdminToken, new Types.ObjectId().toHexString());

      expect(response.status).toBe(404);
      expectErrorBody(response.body, 'USER_NOT_FOUND');
    });

    it('rejects an id that is not an ObjectId with 400 VALIDATION_FAILED', async () => {
      const response = await createResetLink(superAdminToken, 'not-an-id');

      expect(response.status).toBe(400);
      expectErrorBody(response.body, 'VALIDATION_FAILED');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const user = await createAccount(app);

      const response = await request(server()).post(`/api/users/${user.id}/password-setup-links`);

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 403 FORBIDDEN to an organization admin, even for a super admin account', async () => {
      const response = await createResetLink(await organizationAdminToken(), superAdminId);

      expect(response.status).toBe(403);
      expectErrorBody(response.body, 'FORBIDDEN');
      expect(await tokenModel.countDocuments({ userId: superAdminId }).exec()).toBe(0);
    });
  });
});
