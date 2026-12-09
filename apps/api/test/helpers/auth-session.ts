import { expect } from '@jest/globals';
import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from '@baseball-tournaments/contracts/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { parseSetCookie, type SetCookie } from 'cookie';
import request, { type Response } from 'supertest';
import { SECURE_REFRESH_COOKIE_NAME } from '../../src/core/auth/refresh-cookie';
import { PasswordHasher } from '../../src/core/users/password-hasher';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { CreateUserData, UserRecord } from '../../src/core/users/users.types';
import { buildUserInput } from '../builders/user.builder';

/** Test-only fake password (never a real one); long enough for the policy. */
export const FAKE_PASSWORD = 'fake-password-for-tests-1';

/** Headers that pass the CSRF checks from a non-browser client (no Origin, no Sec-Fetch-Site). */
export const CSRF_HEADERS: Readonly<Record<string, string>> = { [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE };

/**
 * An account with a password, created through the repository (no endpoint creates accounts yet).
 * `overrides` changes other fields, for example `{ mustChangePassword: true }`.
 */
export async function createUserWithPassword(
  app: NestExpressApplication,
  password: string = FAKE_PASSWORD,
  overrides: Omit<Partial<CreateUserData>, 'passwordHash'> = {},
): Promise<UserRecord> {
  const passwordHash = await app.get(PasswordHasher).hash(password);
  return app.get(UsersRepository).create({ ...buildUserInput(), ...overrides, passwordHash });
}

/**
 * The refresh cookie of a response, parsed, or `undefined` when the response sets none. Supertest
 * does not keep cookies (and would not resend a `Secure` one over http), so tests read it here and
 * send it back with `cookieHeader`.
 */
export function refreshCookieOf(response: Response): SetCookie | undefined {
  const header: unknown = response.headers['set-cookie'];
  const lines = Array.isArray(header) ? header.filter((line): line is string => typeof line === 'string') : [];
  return lines.map((line) => parseSetCookie(line)).find((cookie) => cookie.name === SECURE_REFRESH_COOKIE_NAME);
}

/** The refresh token a response set; fails the test when there is none. */
export function refreshTokenOf(response: Response): string {
  const value = refreshCookieOf(response)?.value;
  if (value === undefined || value === '') throw new Error('expected a refresh cookie with a value');
  return value;
}

/** A `Cookie` header carrying `token` as the refresh cookie. */
export function cookieHeader(token: string): string {
  return `${SECURE_REFRESH_COOKIE_NAME}=${token}`;
}

export interface LoggedInSession {
  readonly accessToken: string;
  readonly refreshToken: string;
}

/** Signs `user` in through `POST /api/auth/login` and returns both tokens. */
export async function loginAs(
  app: NestExpressApplication,
  user: Pick<UserRecord, 'email'>,
  password: string = FAKE_PASSWORD,
): Promise<LoggedInSession> {
  const response = await request(app.getHttpServer()).post('/api/auth/login').send({ email: user.email, password });
  expect(response.status).toBe(200);
  const body: unknown = response.body;
  if (typeof body !== 'object' || body === null || !('accessToken' in body) || typeof body.accessToken !== 'string') {
    throw new Error('expected an access token in the login response');
  }
  return { accessToken: body.accessToken, refreshToken: refreshTokenOf(response) };
}

/** `POST /api/auth/refresh` with the CSRF header and `token` as the cookie. */
export function refreshWith(app: NestExpressApplication, token: string): request.Test {
  return request(app.getHttpServer()).post('/api/auth/refresh').set(CSRF_HEADERS).set('Cookie', cookieHeader(token));
}
