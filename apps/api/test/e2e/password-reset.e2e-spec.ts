import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection, Model } from 'mongoose';
import request from 'supertest';
import { Clock } from '../../src/common/time/clock';
import { CORE_AUDIT_ACTIONS } from '../../src/core/audit-log/audit-actions';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { PASSWORD_SETUP_LINK_TTL_MS, PasswordSetupService } from '../../src/core/auth/password-setup.service';
import { PASSWORD_SETUP_PURPOSES } from '../../src/core/auth/password-setup.types';
import { UsersRepository } from '../../src/core/users/users.repository';
import {
  accessTokenFor,
  createAccount,
  createSuperAdmin,
  idOf,
  setupTokenOf,
  syncAdministrationCollections,
} from '../helpers/admin-fixtures';
import { createUserWithPassword, loginAs, refreshCookieOf, refreshWith } from '../helpers/auth-session';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';
import { FakeClock } from '../helpers/fake-clock';
import { buildUserInput } from '../builders/user.builder';

/** High enough that the rate limits never interfere. */
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };
const NEW_PASSWORD = 'fake-new-password-for-tests-4';
/** A well-formed token (43 base64url characters) that was never issued. */
const UNKNOWN_TOKEN = 'A'.repeat(43);

describe('Password reset with a setup link (e2e)', () => {
  let app: NestExpressApplication;
  let clock: FakeClock;
  let auditLogModel: Model<AuditLog>;
  let superAdminToken: string;

  beforeAll(async () => {
    // Starts at the real time: the TTL indexes work with the real clock.
    clock = new FakeClock(new Date());
    app = await createTestApp({
      config: { rateLimit: UNLIMITED, authRateLimit: UNLIMITED },
      providers: [{ provide: Clock, useValue: clock }],
    });
    await syncAdministrationCollections(app);
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    superAdminToken = await accessTokenFor(app, await createSuperAdmin(app));
  });

  beforeEach(() => {
    clock.set(new Date());
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  const resetPassword = (token: string, newPassword: string = NEW_PASSWORD): request.Test =>
    request(app.getHttpServer()).post('/api/auth/password-reset').send({ token, newPassword });
  const login = (email: string, password: string): request.Test =>
    request(app.getHttpServer()).post('/api/auth/login').send({ email, password });

  /** Invites an account through the API and returns its email and invitation token. */
  async function invite(): Promise<{ readonly id: string; readonly email: string; readonly token: string }> {
    const email = buildUserInput().email;
    const response = await request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email })
      .expect(201);
    return { id: idOf((response.body as { user: unknown }).user), email, token: setupTokenOf(response.body) };
  }

  it('lets an invited account set its password with the link (204, no session) and then sign in', async () => {
    const invited = await invite();

    const response = await resetPassword(invited.token);
    const signIn = await login(invited.email, NEW_PASSWORD);

    expect(response.status).toBe(204);
    expect(response.body).toEqual({});
    expect(refreshCookieOf(response)).toBeUndefined();
    expect(signIn.status).toBe(200);
  });

  it('works without the CSRF header: it neither reads nor sets the refresh cookie', async () => {
    const invited = await invite();

    const response = await resetPassword(invited.token).set('Origin', 'https://evil.example.test');

    expect(response.status).toBe(204);
  });

  it('answers 400 PASSWORD_SETUP_TOKEN_INVALID the second time a link is used', async () => {
    const invited = await invite();
    await resetPassword(invited.token).expect(204);

    const response = await resetPassword(invited.token, 'fake-another-password-5');

    expect(response.status).toBe(400);
    expectErrorBody(response.body, 'PASSWORD_SETUP_TOKEN_INVALID');
    expect((await login(invited.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('answers 400 PASSWORD_SETUP_TOKEN_INVALID once the link has expired', async () => {
    const invited = await invite();
    clock.advanceMs(PASSWORD_SETUP_LINK_TTL_MS);

    const response = await resetPassword(invited.token);

    expect(response.status).toBe(400);
    expectErrorBody(response.body, 'PASSWORD_SETUP_TOKEN_INVALID');
  });

  it('accepts the link one millisecond before it expires', async () => {
    const invited = await invite();
    clock.advanceMs(PASSWORD_SETUP_LINK_TTL_MS - 1);

    const response = await resetPassword(invited.token);

    expect(response.status).toBe(204);
  });

  it('gives the same body for an unknown, a malformed, a used and an expired token', async () => {
    const used = await invite();
    await resetPassword(used.token).expect(204);
    const expired = await invite();
    const unknown = await resetPassword(UNKNOWN_TOKEN);
    const malformed = await resetPassword('not a token');
    const reused = await resetPassword(used.token);
    clock.advanceMs(PASSWORD_SETUP_LINK_TTL_MS);

    const late = await resetPassword(expired.token);

    const bodies = [unknown, malformed, reused, late].map((response) => {
      expect(response.status).toBe(400);
      return response.body as unknown;
    });
    for (const body of bodies) expect(body).toStrictEqual(bodies[0]);
    expectErrorBody(bodies[0], 'PASSWORD_SETUP_TOKEN_INVALID');
  });

  it('answers 400 PASSWORD_SETUP_TOKEN_INVALID for an inactive account', async () => {
    const invited = await invite();
    await app.get(UsersRepository).setStatus(invited.id, 'inactive');

    const response = await resetPassword(invited.token);

    expect(response.status).toBe(400);
    expectErrorBody(response.body, 'PASSWORD_SETUP_TOKEN_INVALID');
  });

  it('rejects the email as password with 400 differsFromEmail and keeps the link usable', async () => {
    const invited = await invite();

    const rejected = await resetPassword(invited.token, invited.email);
    const accepted = await resetPassword(invited.token);

    expect(rejected.status).toBe(400);
    const body = expectErrorBody(rejected.body, 'VALIDATION_FAILED');
    expect(body.details).toEqual({ fields: [{ field: 'newPassword', constraints: ['differsFromEmail'] }] });
    expect(JSON.stringify(rejected.body)).not.toContain(invited.email);
    expect(accepted.status).toBe(204);
  });

  it('rejects an 11-character password with 400 minLength', async () => {
    const invited = await invite();

    const response = await resetPassword(invited.token, 'x'.repeat(11));

    expect(response.status).toBe(400);
    const body = expectErrorBody(response.body, 'VALIDATION_FAILED');
    expect(JSON.stringify(body.details)).toContain('minLength');
  });

  it('rejects a body without a token with 400 VALIDATION_FAILED', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/password-reset')
      .send({ newPassword: NEW_PASSWORD });

    expect(response.status).toBe(400);
    expectErrorBody(response.body, 'VALIDATION_FAILED');
  });

  it('revokes every session, clears mustChangePassword and replaces the old password', async () => {
    const user = await createUserWithPassword(app, undefined, { mustChangePassword: true });
    const session = await loginAs(app, user);
    const { token } = await app.get(PasswordSetupService).issue(user.id, PASSWORD_SETUP_PURPOSES.RESET);

    await resetPassword(token).expect(204);
    const me = await request(app.getHttpServer()).get('/api/me').set('Authorization', `Bearer ${session.accessToken}`);
    const refresh = await refreshWith(app, session.refreshToken);
    const stored = await app.get(UsersRepository).findById(user.id);

    expect(me.status).toBe(401);
    expect(refresh.status).toBe(401);
    expect(stored?.mustChangePassword).toBe(false);
    expect((await login(user.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('records the reset with its purpose, and a failure with a reason, never the token or the email', async () => {
    const invited = await invite();

    await resetPassword(invited.token).set('x-request-id', 'fake-reset-ok').expect(204);
    await resetPassword(invited.token).set('x-request-id', 'fake-reset-again').expect(400);

    const succeeded = await auditLogModel.find({ requestId: 'fake-reset-ok' }).lean().exec();
    const failed = await auditLogModel.find({ requestId: 'fake-reset-again' }).lean().exec();
    expect(succeeded).toHaveLength(1);
    expect(succeeded[0]).toMatchObject({ action: CORE_AUDIT_ACTIONS.USER_PASSWORD_RESET, reason: 'invite' });
    expect(succeeded[0]?.actorId?.toHexString()).toBe(invited.id);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      action: CORE_AUDIT_ACTIONS.AUTH_PASSWORD_RESET_FAILED,
      actorType: 'anonymous',
      reason: 'usedToken',
    });
    expect(failed[0]?.entityId?.toHexString()).toBe(invited.id);
    expect(failed[0]?.expiresAt).toBeInstanceOf(Date);
    const serialized = JSON.stringify([...succeeded, ...failed]);
    for (const secret of [invited.token, invited.email, NEW_PASSWORD]) expect(serialized).not.toContain(secret);
  });

  it('records an unknown token without any account', async () => {
    await resetPassword(UNKNOWN_TOKEN).set('x-request-id', 'fake-reset-unknown').expect(400);

    const entries = await auditLogModel.find({ requestId: 'fake-reset-unknown' }).lean().exec();

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ reason: 'unknownToken', actorType: 'anonymous' });
    expect(entries[0]?.entityId).toBeUndefined();
  });

  it('keeps a link of one account from touching another account', async () => {
    const invited = await invite();
    const other = await createAccount(app);

    await resetPassword(invited.token).expect(204);

    expect((await app.get(UsersRepository).findById(other.id))?.tokenVersion).toBe(other.tokenVersion);
  });
});
