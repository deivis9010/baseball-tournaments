import type { MeMembership, MembershipScope } from '@baseball-tournaments/contracts/core';
import { describe, expect, it } from '@jest/globals';
import {
  holdsOrganizationRole,
  isOrganizationAdmin,
  type OrganizationAccessSubject,
} from '../../../../src/core/organizations/organization-access';
import { OrganizationRoles } from '../../../../src/core/organizations/organization-roles';

const ORGANIZATION_A = '665f1c2e8a1b2c3d4e5f6a01';
const ORGANIZATION_B = '665f1c2e8a1b2c3d4e5f6a02';

// Opaque roles, as the core sees them: roleA administers, roleB is team-scoped, roleC is a plain member.
const REGISTRY = new OrganizationRoles({ roles: ['roleA', 'roleB', 'roleC'], adminRoles: ['roleA'] });

function membership(organizationId: string, role: string, scope?: MembershipScope): MeMembership {
  return {
    organizationId,
    organizationName: 'Fake Organization',
    organizationSlug: 'fake-organization',
    role,
    ...(scope === undefined ? {} : { scope }),
  };
}

function subject(overrides: Partial<OrganizationAccessSubject> = {}): OrganizationAccessSubject {
  return { platformRoles: [], memberships: [], ...overrides };
}

describe('isOrganizationAdmin', () => {
  it('is true for a super admin without memberships', () => {
    const user = subject({ platformRoles: ['superAdmin'] });

    expect(isOrganizationAdmin(user, ORGANIZATION_A, REGISTRY)).toBe(true);
  });

  it('is true for an admin role in this organization', () => {
    const user = subject({ memberships: [membership(ORGANIZATION_A, 'roleA')] });

    expect(isOrganizationAdmin(user, ORGANIZATION_A, REGISTRY)).toBe(true);
  });

  it('is false for an admin role in another organization', () => {
    const user = subject({ memberships: [membership(ORGANIZATION_B, 'roleA')] });

    expect(isOrganizationAdmin(user, ORGANIZATION_A, REGISTRY)).toBe(false);
  });

  it('is false for a non-admin role in this organization', () => {
    const user = subject({ memberships: [membership(ORGANIZATION_A, 'roleC')] });

    expect(isOrganizationAdmin(user, ORGANIZATION_A, REGISTRY)).toBe(false);
  });

  it('is false for a team-scoped role in this organization', () => {
    const user = subject({ memberships: [membership(ORGANIZATION_A, 'roleB', { type: 'team', id: 'fake-team' })] });

    expect(isOrganizationAdmin(user, ORGANIZATION_A, REGISTRY)).toBe(false);
  });

  it('is false for an account without memberships', () => {
    expect(isOrganizationAdmin(subject(), ORGANIZATION_A, REGISTRY)).toBe(false);
  });

  it('is true when one of several memberships is an admin role here', () => {
    const user = subject({
      memberships: [
        membership(ORGANIZATION_B, 'roleA'),
        membership(ORGANIZATION_A, 'roleC'),
        membership(ORGANIZATION_A, 'roleA'),
      ],
    });

    expect(isOrganizationAdmin(user, ORGANIZATION_A, REGISTRY)).toBe(true);
  });
});

describe('holdsOrganizationRole', () => {
  it('only matches memberships of the given organization', () => {
    const user = subject({ memberships: [membership(ORGANIZATION_B, 'roleC')] });

    expect(holdsOrganizationRole(user, ORGANIZATION_A, () => true)).toBe(false);
    expect(holdsOrganizationRole(user, ORGANIZATION_B, () => true)).toBe(true);
  });

  it('lets a super admin pass whatever the role test', () => {
    const user = subject({ platformRoles: ['superAdmin'] });

    expect(holdsOrganizationRole(user, ORGANIZATION_A, () => false)).toBe(true);
  });
});
