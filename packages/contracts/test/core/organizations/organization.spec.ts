import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ORGANIZATION_LIMITS,
  ORGANIZATION_SLUG_PATTERN,
  ORGANIZATION_STATUSES,
  type CreateMembershipRequest,
  type CreateOrganizationRequest,
  type Membership,
  type MembershipAccount,
  type MembershipResponse,
  type MembershipWithAccountResponse,
  type MembershipScope,
  type OrganizationResponse,
  type OrganizationStatus,
  type UpdateOrganizationRequest,
} from '../../../src/core/index.js';

describe('organization contract', () => {
  it('has the active and inactive statuses', () => {
    expect(ORGANIZATION_STATUSES).toEqual({ ACTIVE: 'active', INACTIVE: 'inactive' });
    expectTypeOf<OrganizationStatus>().toEqualTypeOf<'active' | 'inactive'>();
  });

  it('has the organization shapes', () => {
    expectTypeOf<OrganizationResponse['status']>().toEqualTypeOf<OrganizationStatus>();
    expectTypeOf<keyof CreateOrganizationRequest>().toEqualTypeOf<'name' | 'slug'>();
  });

  it('makes name and slug optional on update, never null, and leaves the status out', () => {
    expectTypeOf<UpdateOrganizationRequest>().toEqualTypeOf<{
      readonly name?: string;
      readonly slug?: string;
    }>();
    expectTypeOf<{ name: null }>().not.toExtend<UpdateOrganizationRequest>();
    expectTypeOf<{ status: 'inactive' }>().not.toExtend<UpdateOrganizationRequest>();
  });

  it('has the name and slug limits', () => {
    expect(ORGANIZATION_LIMITS).toEqual({
      name: { minLength: 1, maxLength: 120 },
      slug: { minLength: 2, maxLength: 60 },
    });
  });

  it.each(['fake-league', 'liga-5-colonias', 'a1'])('accepts the slug %s', (slug) => {
    expect(ORGANIZATION_SLUG_PATTERN.test(slug)).toBe(true);
  });

  it.each(['Fake_League', 'fake league', '-fake', 'fake-', 'fake--league', 'Fake'])('rejects the slug %s', (slug) => {
    expect(ORGANIZATION_SLUG_PATTERN.test(slug)).toBe(false);
  });
});

describe('membership response contract', () => {
  it('is a membership with an opaque role plus its id, user and creation date', () => {
    expectTypeOf<MembershipResponse>().toExtend<Membership<string>>();
    expectTypeOf<keyof MembershipResponse>().toEqualTypeOf<
      'id' | 'userId' | 'organizationId' | 'role' | 'scope' | 'createdAt'
    >();
  });

  it('creates a membership with an optional scope', () => {
    expectTypeOf<CreateMembershipRequest['role']>().toEqualTypeOf<string>();
    expectTypeOf<CreateMembershipRequest['scope']>().toEqualTypeOf<MembershipScope | undefined>();
  });
});

describe('membership with account contract', () => {
  it('is a membership response plus its account', () => {
    expectTypeOf<MembershipWithAccountResponse>().toExtend<MembershipResponse>();
    expectTypeOf<MembershipWithAccountResponse['account']>().toEqualTypeOf<MembershipAccount>();
  });

  it('exposes only the email, the optional display name and whether the account is active', () => {
    expectTypeOf<keyof MembershipAccount>().toEqualTypeOf<'email' | 'displayName' | 'active'>();
    expectTypeOf<MembershipAccount['displayName']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<MembershipAccount['active']>().toEqualTypeOf<boolean>();
  });
});
