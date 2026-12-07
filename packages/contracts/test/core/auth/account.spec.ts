import { describe, expectTypeOf, it } from 'vitest';
import type { MeResponse, Membership, PlatformRole } from '../../../src/core/index.js';

describe('account contract', () => {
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
