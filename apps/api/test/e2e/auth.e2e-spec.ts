import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { USER_STATUSES } from '@baseball-tournaments/contracts/core';
import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Model } from 'mongoose';
import request from 'supertest';
import { EDGE_CLIENT_IP_HEADER, EDGE_PROXY_SECRET_HEADER } from '../../src/common/security/edge-proxy-headers';
import { Clock } from '../../src/common/time/clock';
import { CORE_AUDIT_ACTIONS } from '../../src/core/audit-log/audit-actions';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import { REFRESH_REUSE_GRACE_MS } from '../../src/core/auth/refresh-token.service';
import { RefreshToken } from '../../src/core/auth/schemas/refresh-token.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import {
  cookieHeader,
  createUserWithPassword,
  CSRF_HEADERS,
  FAKE_PASSWORD,
  loginAs,
  refreshCookieOf,
  refreshTokenOf,
  refreshWith,
} from '../helpers/auth-session';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';
import { FakeClock } from '../helpers/fake-clock';
import { buildUserInput } from '../builders/user.builder';

const ALLOWED_ORIGIN = 'http://localhost:5173';
const FOREIGN_ORIGIN = 'http://fake-evil.example';
const MS_PER_MINUTE = 60_000;
/** The test config: 5 failures lock for 15 minutes; refresh tokens idle 7 days. */
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * MS_PER_MINUTE;
const IDLE_SECONDS = 7 * 86_400;
/** High enough that the login limit never interferes outside its own test. */
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };

describe('Auth session endpoints (e2e)', () => {
  let app: NestExpressApplication;
  let clock: FakeClock;
  let auditLogModel: Model<AuditLog>;
  let refreshTokenModel: Model<RefreshToken>;

  beforeAll(async () => {
    // Starts at the real time: the TTL index of the refresh tokens works with the real clock, so a
    // token "expired" in the past could vanish in the middle of a test.
    clock = new FakeClock(new Date());
    app = await createTestApp({
      config: { rateLimit: UNLIMITED, authRateLimit: UNLIMITED },
      providers: [{ provide: Clock, useValue: clock }],
    });
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    refreshTokenModel = app.get<Model<RefreshToken>>(getModelToken(RefreshToken.name));
  });

  beforeEach(() => {
    clock.set(new Date());
  });

  afterAll(async () => {
    await app.close();
  });

  const login = (email: string, password: string): request.Test =>
    request(app.getHttpServer()).post('/api/auth/login').send({ email, password });

  describe('POST /api/auth/login', () => {
    it('answers 200 with an access token and sets the refresh cookie with its security attributes', async () => {
      const user = await createUserWithPassword(app);

      const response = await login(user.email, FAKE_PASSWORD);

      expect(response.status).toBe(200);
      expect(Object.keys(response.body as object).sort()).toEqual(['accessToken', 'expiresIn']);
      expect(response.body).toMatchObject({ expiresIn: 900 });
      expect(response.headers['cache-control']).toBe('no-store');
      const cookie = refreshCookieOf(response);
      expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/api/auth' });
      expect(cookie?.domain).toBeUndefined();
      expect(cookie?.maxAge).toBe(IDLE_SECONDS);
    });

    it('signs an access token for the account and its token version', async () => {
      const user = await createUserWithPassword(app);

      const { accessToken } = await loginAs(app, user);

      await expect(app.get(AccessTokenService).verify(accessToken)).resolves.toEqual({ sub: user.id, tv: 0 });
    });

    it('finds the account whatever the case and spaces of the email', async () => {
      const user = await createUserWithPassword(app);

      const response = await login(`  ${user.email.toUpperCase()} `, FAKE_PASSWORD);

      expect(response.status).toBe(200);
    });

    it('answers the same 401 INVALID_CREDENTIALS for a wrong password, an unknown email and an inactive account', async () => {
      const user = await createUserWithPassword(app);
      const inactive = await createUserWithPassword(app);
      await app.get(UsersRepository).setStatus(inactive.id, USER_STATUSES.INACTIVE);

      const responses = await Promise.all([
        login(user.email, 'fake-wrong-password'),
        login('nobody@example.test', FAKE_PASSWORD),
        login(inactive.email, FAKE_PASSWORD),
      ]);

      for (const response of responses) {
        expect(response.status).toBe(401);
        expect(response.body).toEqual({ code: 'INVALID_CREDENTIALS' });
        expect(refreshCookieOf(response)).toBeUndefined();
      }
    });

    it('answers 401 INVALID_CREDENTIALS for an invited account without a password', async () => {
      const invited = await app.get(UsersRepository).create(buildUserInput());

      const response = await login(invited.email, FAKE_PASSWORD);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ code: 'INVALID_CREDENTIALS' });
    });

    it('locks the account after 5 failures, even for the right password, until 15 minutes pass', async () => {
      const user = await createUserWithPassword(app);
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        await login(user.email, 'fake-wrong-password').expect(401);
      }

      const whileLocked = await login(user.email, FAKE_PASSWORD);
      clock.advanceMs(LOCKOUT_MS);
      const afterLock = await login(user.email, FAKE_PASSWORD);

      expect(whileLocked.status).toBe(401);
      expect(whileLocked.body).toEqual({ code: 'INVALID_CREDENTIALS' });
      expect(afterLock.status).toBe(200);
    });

    it('does not extend the lock with attempts made while it is in force', async () => {
      const user = await createUserWithPassword(app);
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        await login(user.email, 'fake-wrong-password').expect(401);
      }
      clock.advanceMs(LOCKOUT_MS - MS_PER_MINUTE);
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        await login(user.email, 'fake-wrong-password').expect(401);
      }

      clock.advanceMs(MS_PER_MINUTE);
      const response = await login(user.email, FAKE_PASSWORD);

      expect(response.status).toBe(200);
    });

    it('resets the failure count after a successful login', async () => {
      const user = await createUserWithPassword(app);
      for (let attempt = 0; attempt < MAX_ATTEMPTS - 1; attempt += 1) {
        await login(user.email, 'fake-wrong-password').expect(401);
      }
      await login(user.email, FAKE_PASSWORD).expect(200);

      await login(user.email, 'fake-wrong-password').expect(401);
      const response = await login(user.email, FAKE_PASSWORD);

      expect(response.status).toBe(200);
    });

    it('rejects a body with extra fields with 400 VALIDATION_FAILED', async () => {
      const user = await createUserWithPassword(app);

      const response = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: user.email, password: FAKE_PASSWORD, isAdmin: true });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'isAdmin', constraints: ['whitelistValidation'] }],
      });
    });

    it('rejects a malformed email or an empty password with 400, without echoing them', async () => {
      const response = await login('not-an-email', '');

      expect(response.status).toBe(400);
      expect(JSON.stringify(response.body)).not.toContain('not-an-email');
      expect(expectErrorBody(response.body, 'VALIDATION_FAILED').details).toMatchObject({
        fields: [{ field: 'email' }, { field: 'password' }],
      });
    });

    it('lets a short (pre-policy) password fail with 401 instead of 400', async () => {
      const user = await createUserWithPassword(app);

      const response = await login(user.email, 'short');

      expect(response.status).toBe(401);
    });

    it('records the login in the audit log with the request id, without the email', async () => {
      const user = await createUserWithPassword(app);

      await login(user.email, FAKE_PASSWORD).set('x-request-id', 'fake-login-request').expect(200);

      const entries = await auditLogModel.find({ requestId: 'fake-login-request' }).lean().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_SUCCEEDED, actorType: 'user' });
      expect(entries[0]?.actorId?.toHexString()).toBe(user.id);
      expect(JSON.stringify(entries)).not.toContain(user.email);
    });

    it('records a failed attempt as anonymous about the account, and the lock when it starts', async () => {
      const user = await createUserWithPassword(app);
      for (let attempt = 0; attempt < MAX_ATTEMPTS - 1; attempt += 1) {
        await login(user.email, 'fake-wrong-password').expect(401);
      }

      await login(user.email, 'fake-wrong-password').set('x-request-id', 'fake-lock-request').expect(401);

      const entries = await auditLogModel.find({ requestId: 'fake-lock-request' }).sort({ action: 1 }).lean().exec();
      expect(entries).toMatchObject([
        { action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_FAILED, actorType: 'anonymous', entityType: 'user' },
        { action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_LOCKED, actorType: 'anonymous', entityType: 'user' },
      ]);
      expect(entries.map((entry) => entry.entityId?.toHexString())).toEqual([user.id, user.id]);
      expect(entries.every((entry) => entry.actorId === undefined)).toBe(true);
    });

    it('records a failed attempt with an unknown email without identifying anyone', async () => {
      await login('nobody-else@example.test', FAKE_PASSWORD).set('x-request-id', 'fake-unknown-request').expect(401);

      const entries = await auditLogModel.find({ requestId: 'fake-unknown-request' }).lean().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_FAILED, actorType: 'anonymous' });
      expect(entries[0]?.entityId).toBeUndefined();
      expect(JSON.stringify(entries)).not.toContain('nobody-else');
    });
  });

  describe('POST /api/auth/refresh', () => {
    it('rotates the refresh token and returns a new access token', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);

      const response = await refreshWith(app, session.refreshToken);

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({ expiresIn: 900 });
      const rotated = refreshTokenOf(response);
      expect(rotated).not.toBe(session.refreshToken);
      expect(refreshCookieOf(response)).toMatchObject({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/api/auth',
      });
    });

    it('rejects the old token once it was rotated', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);
      await refreshWith(app, session.refreshToken).expect(200);

      const response = await refreshWith(app, session.refreshToken);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ code: 'UNAUTHENTICATED' });
    });

    it('revokes the whole family when a rotated token is reused after the grace period', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);
      const rotated = refreshTokenOf(await refreshWith(app, session.refreshToken).expect(200));
      clock.advanceMs(REFRESH_REUSE_GRACE_MS);

      const reuse = await refreshWith(app, session.refreshToken);
      const afterReuse = await refreshWith(app, rotated);

      expect(reuse.status).toBe(401);
      expect(afterReuse.status).toBe(401);
      expect(
        await auditLogModel.countDocuments({
          action: CORE_AUDIT_ACTIONS.AUTH_REFRESH_REUSE_DETECTED,
          actorId: user.id,
        }),
      ).toBe(1);
    });

    it('answers 401 UNAUTHENTICATED and clears the cookie when there is no cookie', async () => {
      const response = await request(app.getHttpServer()).post('/api/auth/refresh').set(CSRF_HEADERS);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ code: 'UNAUTHENTICATED' });
      expect(refreshCookieOf(response)).toMatchObject({ value: '', maxAge: 0, path: '/api/auth' });
    });

    it('answers 401 and clears the cookie for a malformed token', async () => {
      const response = await refreshWith(app, 'fake-malformed-token');

      expect(response.status).toBe(401);
      expect(refreshCookieOf(response)).toMatchObject({ value: '', maxAge: 0 });
    });

    it('answers 401, clears the cookie and revokes the family without a new token when the account was deactivated', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);
      await app.get(UsersRepository).setStatus(user.id, USER_STATUSES.INACTIVE);

      const response = await refreshWith(app, session.refreshToken);
      await app.get(UsersRepository).setStatus(user.id, USER_STATUSES.ACTIVE);
      const afterReactivation = await refreshWith(app, session.refreshToken);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ code: 'UNAUTHENTICATED' });
      expect(refreshCookieOf(response)).toMatchObject({ value: '', maxAge: 0, path: '/api/auth' });
      expect(afterReactivation.status).toBe(401);
      const tokens = await refreshTokenModel.find({ userId: user.id }).lean().exec();
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.revokedAt).toBeInstanceOf(Date);
    });

    it('answers 401 and stores no new token when the account was deleted', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);
      await app.get<Model<User>>(getModelToken(User.name)).deleteOne({ _id: user.id }).exec();

      const response = await refreshWith(app, session.refreshToken);

      expect(response.status).toBe(401);
      expect(await refreshTokenModel.countDocuments({ userId: user.id, revokedAt: null })).toBe(0);
      expect(await refreshTokenModel.countDocuments({ userId: user.id })).toBe(1);
    });

    it('answers 403 CSRF_CHECK_FAILED without the X-Requested-With header', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);

      const response = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', cookieHeader(session.refreshToken));

      expect(response.status).toBe(403);
      expect(response.body).toEqual({ code: 'CSRF_CHECK_FAILED' });
    });

    it('answers 403 CSRF_CHECK_FAILED for an Origin outside the allow-list', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);

      const response = await refreshWith(app, session.refreshToken).set('Origin', FOREIGN_ORIGIN);

      expect(response.status).toBe(403);
      expect(response.body).toEqual({ code: 'CSRF_CHECK_FAILED' });
    });

    it('answers 403 for a cross-site request without Origin', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);

      const response = await refreshWith(app, session.refreshToken).set('Sec-Fetch-Site', 'cross-site');

      expect(response.status).toBe(403);
    });

    it('accepts an Origin of the allow-list', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);

      const response = await refreshWith(app, session.refreshToken).set('Origin', ALLOWED_ORIGIN);

      expect(response.status).toBe(200);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('answers 204, clears the cookie, and the refresh fails afterwards', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);

      const response = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set(CSRF_HEADERS)
        .set('Cookie', cookieHeader(session.refreshToken));
      const refresh = await refreshWith(app, session.refreshToken);

      expect(response.status).toBe(204);
      expect(refreshCookieOf(response)).toMatchObject({ value: '', maxAge: 0, path: '/api/auth', httpOnly: true });
      expect(refresh.status).toBe(401);
      expect(await auditLogModel.countDocuments({ action: CORE_AUDIT_ACTIONS.AUTH_LOGOUT, actorId: user.id })).toBe(1);
    });

    it('is idempotent: a second logout with the same cookie answers 204 and records nothing more', async () => {
      const user = await createUserWithPassword(app);
      const session = await loginAs(app, user);
      const logout = (): request.Test =>
        request(app.getHttpServer())
          .post('/api/auth/logout')
          .set(CSRF_HEADERS)
          .set('Cookie', cookieHeader(session.refreshToken));
      await logout().expect(204);

      const response = await logout();

      expect(response.status).toBe(204);
      expect(await auditLogModel.countDocuments({ action: CORE_AUDIT_ACTIONS.AUTH_LOGOUT, actorId: user.id })).toBe(1);
    });

    it('answers 204 without a cookie or with an unknown one', async () => {
      const withoutCookie = await request(app.getHttpServer()).post('/api/auth/logout').set(CSRF_HEADERS);
      const withUnknown = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set(CSRF_HEADERS)
        .set('Cookie', cookieHeader('fake-unknown-token'));

      expect(withoutCookie.status).toBe(204);
      expect(withUnknown.status).toBe(204);
    });

    it('answers 403 CSRF_CHECK_FAILED without the X-Requested-With header', async () => {
      const response = await request(app.getHttpServer()).post('/api/auth/logout');

      expect(response.status).toBe(403);
      expect(response.body).toEqual({ code: 'CSRF_CHECK_FAILED' });
    });
  });
});

describe('Login rate limit (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ config: { authRateLimit: { ttlMs: 60_000, limit: 2 } } });
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 429 RATE_LIMIT_EXCEEDED once a client passes the login limit', async () => {
    const send = (): request.Test =>
      request(app.getHttpServer()).post('/api/auth/login').send({ email: 'nobody@example.test', password: 'fake' });
    await send().expect(401);
    await send().expect(401);

    const response = await send();

    expect(response.status).toBe(429);
    expect(response.body).toEqual({ code: 'RATE_LIMIT_EXCEEDED' });
  });

  it('does not apply the login limit to the other auth routes', async () => {
    const response = await request(app.getHttpServer()).post('/api/auth/refresh').set(CSRF_HEADERS);

    expect(response.status).toBe(401);
  });
});

describe('Global rate limit on login (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({
      config: { rateLimit: { ttlMs: 60_000, limit: 2 }, authRateLimit: { ttlMs: 60_000, limit: 10_000 } },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('still applies the global limit to login on top of the auth limit', async () => {
    const send = (): request.Test =>
      request(app.getHttpServer()).post('/api/auth/login').send({ email: 'nobody@example.test', password: 'fake' });
    await send().expect(401);
    await send().expect(401);

    const response = await send();

    expect(response.status).toBe(429);
    expect(response.body).toEqual({ code: 'RATE_LIMIT_EXCEEDED' });
  });
});

/** The test config allows 10 logins per client in 15 minutes; the 11th answers 429. */
const AUTH_LIMIT = 10;
/** Test-only fake secret of the edge proxy (32+ characters). Never a real key. */
const FAKE_EDGE_SECRET = 'fake-edge-proxy-secret-xxxxxxxxxxxxxxxx';

describe('Login rate limit behind the edge proxy (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ config: { edgeProxy: { secret: FAKE_EDGE_SECRET } } });
  });

  afterAll(async () => {
    await app.close();
  });

  const loginFrom = (clientIp: string): request.Test =>
    request(app.getHttpServer())
      .post('/api/auth/login')
      .set(EDGE_PROXY_SECRET_HEADER, FAKE_EDGE_SECRET)
      .set(EDGE_CLIENT_IP_HEADER, clientIp)
      .send({ email: 'nobody@example.test', password: 'fake' });

  it('counts each client IP sent by the proxy in a bucket of its own', async () => {
    for (let attempt = 0; attempt < AUTH_LIMIT; attempt += 1) {
      await loginFrom('203.0.113.10').expect(401);
    }

    const blocked = await loginFrom('203.0.113.10');
    const other = await loginFrom('203.0.113.20');

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ code: 'RATE_LIMIT_EXCEEDED' });
    expect(other.status).toBe(401);
  });
});

describe('Login rate limit without the edge proxy secret (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('ignores the edge headers, so changing the client IP header does not avoid the limit', async () => {
    const loginAsClient = (attempt: number): request.Test =>
      request(app.getHttpServer())
        .post('/api/auth/login')
        .set(EDGE_PROXY_SECRET_HEADER, FAKE_EDGE_SECRET)
        .set(EDGE_CLIENT_IP_HEADER, `203.0.113.${String(attempt + 1)}`)
        .send({ email: 'nobody@example.test', password: 'fake' });
    for (let attempt = 0; attempt < AUTH_LIMIT; attempt += 1) {
      await loginAsClient(attempt).expect(401);
    }

    const response = await loginAsClient(AUTH_LIMIT);

    expect(response.status).toBe(429);
    expect(response.body).toEqual({ code: 'RATE_LIMIT_EXCEEDED' });
  });
});
