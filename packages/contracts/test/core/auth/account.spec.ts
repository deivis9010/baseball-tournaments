import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ACCOUNT_PATHS,
  type AccountPath,
  type MeMembership,
  type MeResponse,
  type Membership,
  type PlatformRole,
} from '../../../src/core/index.js';

describe('account contract', () => {
  it('has the account routes under /me, outside the refresh cookie path', () => {
    expect(ACCOUNT_PATHS).toEqual({ ME: '/me', PASSWORD: '/me/password' });
    expectTypeOf<AccountPath>().toEqualTypeOf<'/me' | '/me/password'>();
  });

  it('keeps organization roles opaque in the memberships', () => {
    expectTypeOf<MeResponse['memberships']>().toEqualTypeOf<readonly MeMembership[]>();
    expectTypeOf<MeMembership>().toExtend<Membership<string>>();
  });

  it('names the organization of each membership', () => {
    expectTypeOf<keyof MeMembership>().toEqualTypeOf<
      'organizationId' | 'role' | 'scope' | 'organizationName' | 'organizationSlug'
    >();
    expectTypeOf<MeMembership['organizationName']>().toEqualTypeOf<string>();
    expectTypeOf<MeMembership['organizationSlug']>().toEqualTypeOf<string>();
  });

  it('lists the platform roles', () => {
    expectTypeOf<MeResponse['platformRoles']>().toEqualTypeOf<readonly PlatformRole[]>();
  });

  it('exposes only public account fields', () => {
    expectTypeOf<keyof MeResponse>().toEqualTypeOf<
      'id' | 'email' | 'displayName' | 'platformRoles' | 'memberships' | 'mustChangePassword'
    >();
  });
});
