import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  AUTH_PATHS,
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  type AccessTokenResponse,
  type AuthPath,
  type LoginRequest,
} from '../../../src/core/index.js';

describe('session contract', () => {
  it('has the auth routes under /auth', () => {
    expect(AUTH_PATHS).toEqual({
      LOGIN: '/auth/login',
      REFRESH: '/auth/refresh',
      LOGOUT: '/auth/logout',
      PASSWORD_RESET: '/auth/password-reset',
    });
  });

  it('types AuthPath as the union of the routes', () => {
    expectTypeOf<AuthPath>().toEqualTypeOf<'/auth/login' | '/auth/refresh' | '/auth/logout' | '/auth/password-reset'>();
  });

  it('requires a lowercase X-Requested-With header with the value fetch', () => {
    expect(CSRF_HEADER_NAME).toBe('x-requested-with');
    expect(CSRF_HEADER_VALUE).toBe('fetch');
  });

  it('carries the access token but never the refresh token in the body', () => {
    expectTypeOf<keyof AccessTokenResponse>().toEqualTypeOf<'accessToken' | 'expiresIn'>();
    expectTypeOf<keyof LoginRequest>().toEqualTypeOf<'email' | 'password'>();
  });
});
