import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection, Model } from 'mongoose';
import request from 'supertest';
import { Clock } from '../../src/common/time/clock';
import { CORE_AUDIT_ACTIONS } from '../../src/core/audit-log/audit-actions';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import { RefreshToken } from '../../src/core/auth/schemas/refresh-token.schema';
import { OrganizationRoles } from '../../src/core/organizations/organization-roles';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { Argon2idPasswordHasher, PasswordHasher } from '../../src/core/users/password-hasher';
import { UsersRepository } from '../../src/core/users/users.repository';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildUserInput } from '../builders/user.builder';
import {
  createUserWithPassword,
  FAKE_PASSWORD,
  loginAs,
  refreshCookieOf,
  refreshTokenOf,
  refreshWith,
} from '../helpers/auth-session';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';
import { FakeClock } from '../helpers/fake-clock';

const NEW_PASSWORD = 'fake-new-password-for-tests-2';
const WRONG_PASSWORD = 'fake-wrong-password';
/** The test config: 5 failures lock the account. */
const MAX_ATTEMPTS = 5;
/** High enough that the auth limit never interferes outside its own test. */
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };

function accessTokenOf(body: unknown): string {
  if (typeof body !== 'object' || body === null || !('accessToken' in body) || typeof body.accessToken !== 'string') {
    throw new Error('expected an access token in the body');
  }
  return body.accessToken;
}

describe('My account (e2e)', () => {
  let app: NestExpressApplication;
  let clock: FakeClock;
  let auditLogModel: Model<AuditLog>;

  beforeAll(async () => {
    // Starts at the real time: the refresh tokens' TTL index works with the real clock.
    clock = new FakeClock(new Date());
    app = await createTestApp({
      config: { rateLimit: UNLIMITED, authRateLimit: UNLIMITED },
      providers: [{ provide: Clock, useValue: clock }],
    });
    // Transactions need the collections to exist.
    await Promise.all(
      [User.name, RefreshToken.name, AuditLog.name, Organization.name, Membership.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
  });

  beforeEach(() => {
    clock.set(new Date());
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  const getMe = (token: string): request.Test =>
    request(app.getHttpServer()).get('/api/me').set('Authorization', `Bearer ${token}`);

  const changePassword = (token: string, body: object): request.Test =>
    request(app.getHttpServer()).put('/api/me/password').set('Authorization', `Bearer ${token}`).send(body);

  const login = (email: string, password: string): request.Test =>
    request(app.getHttpServer()).post('/api/auth/login').send({ email, password });

  describe('GET /api/me', () => {
    it('answers 200 with the public fields of the account and its memberships, never a secret', async () => {
      const user = await createUserWithPassword(app);
      const organizations = app.get(OrganizationsService);
      const organization = await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT);
      const role = app.get(OrganizationRoles).allRoles()[0];
      if (role === undefined) throw new Error('expected a registered role');
      await organizations.addMembership(organization.id, { userId: user.id, role }, SYSTEM_CONTEXT);
      const { accessToken } = await loginAs(app, user);

      const response = await getMe(accessToken);

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toStrictEqual({
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        platformRoles: [],
        memberships: [
          {
            organizationId: organization.id,
            organizationName: organization.name,
            organizationSlug: organization.slug,
            role,
          },
        ],
        mustChangePassword: false,
      });
    });

    it('names only the organizations the account belongs to', async () => {
      const user = await createUserWithPassword(app);
      const other = await createUserWithPassword(app);
      const organizations = app.get(OrganizationsService);
      const [own, foreign] = await Promise.all([
        organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT),
        organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT),
      ]);
      const role = app.get(OrganizationRoles).allRoles()[0];
      if (role === undefined) throw new Error('expected a registered role');
      await organizations.addMembership(own.id, { userId: user.id, role }, SYSTEM_CONTEXT);
      await organizations.addMembership(foreign.id, { userId: other.id, role }, SYSTEM_CONTEXT);
      const { accessToken } = await loginAs(app, user);

      const response = await getMe(accessToken);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        memberships: [{ organizationId: own.id, organizationName: own.name, organizationSlug: own.slug }],
      });
      const body = JSON.stringify(response.body);
      expect(body).not.toContain(foreign.id);
      expect(body).not.toContain(foreign.name);
      expect(body).not.toContain(foreign.slug);
    });

    it('leaves out the display name when the account has none', async () => {
      const user = await app.get(UsersRepository).create({ email: buildUserInput().email });
      const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });

      const response = await getMe(token);

      expect(response.status).toBe(200);
      expect(response.body).not.toHaveProperty('displayName');
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const response = await request(app.getHttpServer()).get('/api/me');

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('answers 200 to an account that must change its password', async () => {
      const user = await createUserWithPassword(app, FAKE_PASSWORD, { mustChangePassword: true });
      const { accessToken } = await loginAs(app, user);

      const response = await getMe(accessToken);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ mustChangePassword: true });
    });
  });

  describe('PUT /api/me/password', () => {
    it('answers 200 with a new access token and a new refresh cookie with its security attributes', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);

      const response = await changePassword(session.accessToken, {
        currentPassword: FAKE_PASSWORD,
        newPassword: NEW_PASSWORD,
      });

      expect(response.status).toBe(200);
      expect(Object.keys(response.body as object).sort()).toEqual(['accessToken', 'expiresIn']);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(refreshCookieOf(response)).toMatchObject({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/api/auth',
      });
      expect(refreshTokenOf(response)).not.toBe(session.refreshToken);
    });

    it('kills the old access and refresh tokens and lets the new ones work', async () => {
      const user = await createUserWithPassword(app);
      const old = await loginAs(app, user);
      const response = await changePassword(old.accessToken, {
        currentPassword: FAKE_PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(200);
      const newAccessToken = accessTokenOf(response.body);
      const newRefreshToken = refreshTokenOf(response);

      const [oldMe, oldRefresh, newMe] = await Promise.all([
        getMe(old.accessToken),
        refreshWith(app, old.refreshToken),
        getMe(newAccessToken),
      ]);
      const newRefresh = await refreshWith(app, newRefreshToken);

      expect(oldMe.status).toBe(401);
      expectErrorBody(oldMe.body, 'UNAUTHENTICATED');
      expect(oldRefresh.status).toBe(401);
      expect(newMe.status).toBe(200);
      expect(newRefresh.status).toBe(200);
    });

    it('replaces the password used to sign in', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);
      await changePassword(accessToken, { currentPassword: FAKE_PASSWORD, newPassword: NEW_PASSWORD }).expect(200);

      const withOld = await login(user.email, FAKE_PASSWORD);
      const withNew = await login(user.email, NEW_PASSWORD);

      expect(withOld.status).toBe(401);
      expect(withNew.status).toBe(200);
    });

    it('records the change in the audit log with the request id, without the email or a password', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);

      await changePassword(accessToken, { currentPassword: FAKE_PASSWORD, newPassword: NEW_PASSWORD })
        .set('x-request-id', 'fake-change-request')
        .expect(200);

      const entries = await auditLogModel.find({ requestId: 'fake-change-request' }).lean().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: CORE_AUDIT_ACTIONS.USER_PASSWORD_CHANGED,
        actorType: 'user',
        entityType: 'user',
      });
      expect(entries[0]?.actorId?.toHexString()).toBe(user.id);
      const stored = JSON.stringify(entries);
      for (const secret of [user.email, FAKE_PASSWORD, NEW_PASSWORD]) expect(stored).not.toContain(secret);
    });

    it('lets an account that must change its password do it, and then reach the other routes', async () => {
      const user = await createUserWithPassword(app, FAKE_PASSWORD, { mustChangePassword: true });
      const organizations = app.get(OrganizationsService);
      const organization = await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT);
      const role = app.get(OrganizationRoles).allRoles()[0];
      if (role === undefined) throw new Error('expected a registered role');
      await organizations.addMembership(organization.id, { userId: user.id, role }, SYSTEM_CONTEXT);
      const examples = `/api/organizations/${organization.id}/examples`;
      const { accessToken } = await loginAs(app, user);
      const before = await request(app.getHttpServer()).get(examples).set('Authorization', `Bearer ${accessToken}`);

      const response = await changePassword(accessToken, { currentPassword: FAKE_PASSWORD, newPassword: NEW_PASSWORD });
      const newToken = accessTokenOf(response.body);
      const after = await request(app.getHttpServer()).get(examples).set('Authorization', `Bearer ${newToken}`);
      const me = await getMe(newToken);

      expect(before.status).toBe(403);
      expectErrorBody(before.body, 'PASSWORD_CHANGE_REQUIRED');
      expect(response.status).toBe(200);
      expect(after.status).toBe(200);
      expect(me.body).toMatchObject({ mustChangePassword: false });
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const response = await request(app.getHttpServer())
        .put('/api/me/password')
        .send({ currentPassword: FAKE_PASSWORD, newPassword: NEW_PASSWORD });

      expect(response.status).toBe(401);
      expectErrorBody(response.body, 'UNAUTHENTICATED');
    });

    it('rejects an 11-character new password with 400 minLength, without echoing it', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);

      const response = await changePassword(accessToken, {
        currentPassword: FAKE_PASSWORD,
        newPassword: 'fake-pass11',
      });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'newPassword', constraints: ['minLength'] }],
      });
      expect(JSON.stringify(response.body)).not.toContain('fake-pass11');
    });

    it('rejects a body with a missing field or extra fields with 400 VALIDATION_FAILED', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);

      const response = await changePassword(accessToken, { newPassword: NEW_PASSWORD, mustChangePassword: false });

      expect(response.status).toBe(400);
      const details = expectErrorBody(response.body, 'VALIDATION_FAILED').details;
      expect(details).toEqual({
        fields: expect.arrayContaining([
          expect.objectContaining({ field: 'mustChangePassword' }),
          expect.objectContaining({ field: 'currentPassword' }),
        ]),
      });
    });

    it('rejects the account email as the new password, whatever its case and spaces, with differsFromEmail', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);

      const response = await changePassword(accessToken, {
        currentPassword: FAKE_PASSWORD,
        newPassword: ` ${user.email.toUpperCase()} `,
      });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'newPassword', constraints: ['differsFromEmail'] }],
      });
    });

    it('rejects the current password as the new one with differsFromCurrent', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);

      const response = await changePassword(accessToken, {
        currentPassword: FAKE_PASSWORD,
        newPassword: FAKE_PASSWORD,
      });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'newPassword', constraints: ['differsFromCurrent'] }],
      });
    });

    it('answers 400 CURRENT_PASSWORD_INCORRECT for a wrong current password and keeps the session', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);

      const response = await changePassword(accessToken, {
        currentPassword: WRONG_PASSWORD,
        newPassword: NEW_PASSWORD,
      });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'CURRENT_PASSWORD_INCORRECT' });
      expect(refreshCookieOf(response)).toBeUndefined();
      await getMe(accessToken).expect(200);
    });

    it('locks the account after 5 wrong current passwords: the login fails and so does the right password', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        await changePassword(accessToken, { currentPassword: WRONG_PASSWORD, newPassword: NEW_PASSWORD }).expect(400);
      }

      const loginWhileLocked = await login(user.email, FAKE_PASSWORD);
      const changeWhileLocked = await changePassword(accessToken, {
        currentPassword: FAKE_PASSWORD,
        newPassword: NEW_PASSWORD,
      });

      expect(loginWhileLocked.status).toBe(401);
      expect(loginWhileLocked.body).toStrictEqual({ code: 'INVALID_CREDENTIALS' });
      expect(changeWhileLocked.status).toBe(400);
      expect(changeWhileLocked.body).toStrictEqual({ code: 'CURRENT_PASSWORD_INCORRECT' });
    });

    it('answers CURRENT_PASSWORD_INCORRECT, not differsFromCurrent, when a wrong current password repeats as the new one', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);

      const response = await changePassword(accessToken, {
        currentPassword: WRONG_PASSWORD,
        newPassword: WRONG_PASSWORD,
      });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'CURRENT_PASSWORD_INCORRECT' });
    });

    it('shares the lockout with the login: failed logins plus one wrong current password lock the account', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);
      for (let attempt = 0; attempt < MAX_ATTEMPTS - 1; attempt += 1) {
        await login(user.email, WRONG_PASSWORD).expect(401);
      }
      await changePassword(accessToken, { currentPassword: WRONG_PASSWORD, newPassword: NEW_PASSWORD }).expect(400);

      const loginWhileLocked = await login(user.email, FAKE_PASSWORD);
      const changeWhileLocked = await changePassword(accessToken, {
        currentPassword: FAKE_PASSWORD,
        newPassword: NEW_PASSWORD,
      });

      expect(loginWhileLocked.status).toBe(401);
      expect(changeWhileLocked.body).toStrictEqual({ code: 'CURRENT_PASSWORD_INCORRECT' });
    });

    it('lets the right current password through once the 15-minute lock is over, and clears the lockout', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        await changePassword(accessToken, { currentPassword: WRONG_PASSWORD, newPassword: NEW_PASSWORD }).expect(400);
      }
      clock.advanceMs(15 * 60_000 + 1);
      const fresh = await loginAs(app, user);

      const response = await changePassword(fresh.accessToken, {
        currentPassword: FAKE_PASSWORD,
        newPassword: NEW_PASSWORD,
      });

      expect(response.status).toBe(200);
      const stored = await app.get(UsersRepository).findByIdWithSecret(user.id);
      expect(stored).toMatchObject({ failedLoginCount: 0 });
      expect(stored).not.toHaveProperty('lockedUntil');
    });

    it('records failures as auth.passwordChange.failed by the account, and the lock when it starts', async () => {
      const user = await createUserWithPassword(app);
      const { accessToken } = await loginAs(app, user);
      for (let attempt = 0; attempt < MAX_ATTEMPTS - 1; attempt += 1) {
        await changePassword(accessToken, { currentPassword: WRONG_PASSWORD, newPassword: NEW_PASSWORD }).expect(400);
      }

      await changePassword(accessToken, { currentPassword: WRONG_PASSWORD, newPassword: NEW_PASSWORD })
        .set('x-request-id', 'fake-change-lock')
        .expect(400);

      const entries = await auditLogModel.find({ requestId: 'fake-change-lock' }).sort({ action: 1 }).lean().exec();
      expect(entries).toMatchObject([
        { action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_LOCKED, actorType: 'user', reason: 'lockStarted' },
        { action: CORE_AUDIT_ACTIONS.AUTH_PASSWORD_CHANGE_FAILED, actorType: 'user', reason: 'wrongPassword' },
      ]);
      expect(entries.map((entry) => entry.entityId?.toHexString())).toEqual([user.id, user.id]);
      expect(JSON.stringify(entries)).not.toContain(WRONG_PASSWORD);
    });
  });
});

describe('My account rate limit (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED, authRateLimit: { ttlMs: 60_000, limit: 2 } } });
  });

  afterAll(async () => {
    await app.close();
  });

  it('puts the password change under the stricter auth limit', async () => {
    const user = await app.get(UsersRepository).create(buildUserInput());
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    const send = (): request.Test =>
      request(app.getHttpServer())
        .put('/api/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPassword: WRONG_PASSWORD, newPassword: NEW_PASSWORD });
    await send().expect(400);
    await send().expect(400);

    const response = await send();

    expect(response.status).toBe(429);
    expectErrorBody(response.body, 'RATE_LIMIT_EXCEEDED');
  });
});

/**
 * The real hasher with a test seam: `beforeNextHash` runs once, at the start of the next `hash`. The
 * password change hashes the new password after reading the account and verifying the current one
 * and before its conditional write, so a hook there is a deterministic "someone else changed it in
 * between", with no timing involved.
 */
class HookedPasswordHasher extends Argon2idPasswordHasher {
  beforeNextHash: (() => Promise<void>) | undefined;

  override async hash(password: string): Promise<string> {
    const hook = this.beforeNextHash;
    this.beforeNextHash = undefined;
    if (hook !== undefined) await hook();
    return super.hash(password);
  }
}

describe('My account password change race (e2e)', () => {
  let app: NestExpressApplication;
  const hasher = new HookedPasswordHasher();

  beforeAll(async () => {
    app = await createTestApp({
      config: { rateLimit: UNLIMITED, authRateLimit: UNLIMITED },
      providers: [{ provide: PasswordHasher, useValue: hasher }],
    });
    await Promise.all(
      [User.name, RefreshToken.name, AuditLog.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 409 PASSWORD_CHANGE_CONFLICT and changes nothing when another change wins in between', async () => {
    const user = await createUserWithPassword(app);
    const session = await loginAs(app, user);
    const winnerHash = await hasher.hash('fake-winner-password-3');
    hasher.beforeNextHash = async (): Promise<void> => {
      await app.get(UsersRepository).setPassword(user.id, winnerHash, user.tokenVersion);
    };

    const response = await request(app.getHttpServer())
      .put('/api/me/password')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .set('x-request-id', 'fake-race-request')
      .send({ currentPassword: FAKE_PASSWORD, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(409);
    expect(response.body).toStrictEqual({ code: 'PASSWORD_CHANGE_CONFLICT' });
    expect(refreshCookieOf(response)).toBeUndefined();
    await login(user.email, NEW_PASSWORD).expect(401);
    await login(user.email, 'fake-winner-password-3').expect(200);
    const refreshTokens = app.get<Model<RefreshToken>>(getModelToken(RefreshToken.name));
    expect(await refreshTokens.countDocuments({ userId: user.id, revokedAt: null })).toBe(2);
    const entries = await app
      .get<Model<AuditLog>>(getModelToken(AuditLog.name))
      .find({ requestId: 'fake-race-request' })
      .lean()
      .exec();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: CORE_AUDIT_ACTIONS.AUTH_PASSWORD_CHANGE_FAILED,
      actorType: 'user',
      reason: 'concurrentChange',
    });
  });

  function login(email: string, password: string): request.Test {
    return request(app.getHttpServer()).post('/api/auth/login').send({ email, password });
  }
});
