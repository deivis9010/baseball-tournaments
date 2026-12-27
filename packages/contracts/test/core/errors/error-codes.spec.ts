import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  AUTH_ERROR_CODES,
  COMMON_ERROR_CODES,
  ERROR_CODES,
  EXAMPLE_ERROR_CODES,
  ORGANIZATION_ERROR_CODES,
  USER_ERROR_CODES,
  type ErrorCode,
} from '../../../src/core/index.js';

const CODE_FORMAT = /^[A-Z][A-Z0-9_]*$/;

const GROUPS = [
  COMMON_ERROR_CODES,
  EXAMPLE_ERROR_CODES,
  AUTH_ERROR_CODES,
  USER_ERROR_CODES,
  ORGANIZATION_ERROR_CODES,
] as const;

describe('ERROR_CODES', () => {
  it('uses each key as its own value', () => {
    const entries = Object.entries(ERROR_CODES);

    for (const [key, value] of entries) {
      expect(value).toBe(key);
    }
  });

  it('only has UPPER_SNAKE_CASE codes', () => {
    const values = Object.values(ERROR_CODES);

    for (const value of values) {
      expect(value).toMatch(CODE_FORMAT);
    }
  });

  it('does not repeat a code between groups', () => {
    const values = GROUPS.flatMap((group) => Object.values(group));

    const repeated = values.filter((value, index) => values.indexOf(value) !== index);

    expect(repeated).toEqual([]);
  });

  it('combines every group without losing a code', () => {
    const groupCount = GROUPS.reduce((count, group) => count + Object.keys(group).length, 0);

    const combinedCount = Object.keys(ERROR_CODES).length;

    expect(combinedCount).toBe(groupCount);
    expect(ERROR_CODES).toEqual({
      ...COMMON_ERROR_CODES,
      ...EXAMPLE_ERROR_CODES,
      ...AUTH_ERROR_CODES,
      ...USER_ERROR_CODES,
      ...ORGANIZATION_ERROR_CODES,
    });
  });

  it('has the auth, user and organization codes', () => {
    expect(AUTH_ERROR_CODES).toEqual({
      INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
      CSRF_CHECK_FAILED: 'CSRF_CHECK_FAILED',
      CURRENT_PASSWORD_INCORRECT: 'CURRENT_PASSWORD_INCORRECT',
      PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
      PASSWORD_CHANGE_CONFLICT: 'PASSWORD_CHANGE_CONFLICT',
      PASSWORD_SETUP_TOKEN_INVALID: 'PASSWORD_SETUP_TOKEN_INVALID',
    });
    expect(USER_ERROR_CODES).toEqual({
      USER_NOT_FOUND: 'USER_NOT_FOUND',
      USER_EMAIL_TAKEN: 'USER_EMAIL_TAKEN',
      LAST_SUPER_ADMIN: 'LAST_SUPER_ADMIN',
      USER_INACTIVE: 'USER_INACTIVE',
    });
    expect(ORGANIZATION_ERROR_CODES).toEqual({
      ORGANIZATION_NOT_FOUND: 'ORGANIZATION_NOT_FOUND',
      ORGANIZATION_SLUG_TAKEN: 'ORGANIZATION_SLUG_TAKEN',
      MEMBERSHIP_NOT_FOUND: 'MEMBERSHIP_NOT_FOUND',
      MEMBERSHIP_EXISTS: 'MEMBERSHIP_EXISTS',
    });
  });

  it('types ErrorCode as the union of the code values', () => {
    expectTypeOf<ErrorCode>().toEqualTypeOf<(typeof ERROR_CODES)[keyof typeof ERROR_CODES]>();
    expectTypeOf<ErrorCode>().toEqualTypeOf<
      | 'INTERNAL_ERROR'
      | 'VALIDATION_FAILED'
      | 'REQUEST_MALFORMED'
      | 'REQUEST_REJECTED'
      | 'UNAUTHENTICATED'
      | 'FORBIDDEN'
      | 'CONFLICT'
      | 'ROUTE_NOT_FOUND'
      | 'PAYLOAD_TOO_LARGE'
      | 'RATE_LIMIT_EXCEEDED'
      | 'SERVICE_UNAVAILABLE'
      | 'EXAMPLE_NOT_FOUND'
      | 'EXAMPLE_NAME_TAKEN'
      | 'INVALID_CREDENTIALS'
      | 'CSRF_CHECK_FAILED'
      | 'CURRENT_PASSWORD_INCORRECT'
      | 'PASSWORD_CHANGE_REQUIRED'
      | 'PASSWORD_CHANGE_CONFLICT'
      | 'PASSWORD_SETUP_TOKEN_INVALID'
      | 'USER_NOT_FOUND'
      | 'USER_EMAIL_TAKEN'
      | 'LAST_SUPER_ADMIN'
      | 'USER_INACTIVE'
      | 'ORGANIZATION_NOT_FOUND'
      | 'ORGANIZATION_SLUG_TAKEN'
      | 'MEMBERSHIP_NOT_FOUND'
      | 'MEMBERSHIP_EXISTS'
    >();
  });
});
