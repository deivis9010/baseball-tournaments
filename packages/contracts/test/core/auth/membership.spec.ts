import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Membership, MembershipScope } from '../../../src/core/index.js';

describe('membership contract', () => {
  it('keeps the role union supplied by the domain', () => {
    expectTypeOf<Membership<'owner' | 'member'>['role']>().toEqualTypeOf<'owner' | 'member'>();
  });

  it('has an optional generic scope', () => {
    expectTypeOf<Membership<'member'>['scope']>().toEqualTypeOf<MembershipScope | undefined>();
    expectTypeOf<MembershipScope>().toEqualTypeOf<{ readonly type: string; readonly id: string }>();
  });

  it('accepts a membership without scope and one scoped to a resource', () => {
    const wide: Membership<'member'> = { organizationId: 'org-1', role: 'member' };
    const scoped: Membership<'member'> = {
      organizationId: 'org-1',
      role: 'member',
      scope: { type: 'team', id: 'team-1' },
    };

    expect(wide.scope).toBeUndefined();
    expect(scoped.scope).toEqual({ type: 'team', id: 'team-1' });
  });
});
