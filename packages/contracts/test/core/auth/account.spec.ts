import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ACCOUNT_PATHS,
  type AccountPath,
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
    expectTypeOf<MeResponse['memberships']>().toEqualTypeOf<readonly Membership<string>[]>();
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
