import { describe, expect, expectTypeOf, it } from 'vitest';
import { PLATFORM_ROLES, type PlatformRole } from '../../../src/core/index.js';

const ROLE_FORMAT = /^[a-z][a-zA-Z0-9]*$/;

describe('PLATFORM_ROLES', () => {
  it('has the super admin role named as in the glossary', () => {
    expect(PLATFORM_ROLES).toEqual({ SUPER_ADMIN: 'superAdmin' });
  });

  it('only has camelCase values', () => {
    const values = Object.values(PLATFORM_ROLES);

    for (const value of values) {
      expect(value).toMatch(ROLE_FORMAT);
    }
  });

  it('types PlatformRole as the union of the role values', () => {
    expectTypeOf<PlatformRole>().toEqualTypeOf<'superAdmin'>();
  });
});
