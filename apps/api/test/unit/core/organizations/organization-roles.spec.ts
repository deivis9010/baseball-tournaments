import { describe, expect, it } from '@jest/globals';
import {
  assertValidOrganizationRoles,
  InvalidOrganizationRolesError,
  OrganizationRoles,
} from '../../../../src/core/organizations/organization-roles';

describe('OrganizationRoles', () => {
  it('knows the registered roles and the admin roles', () => {
    const registry = new OrganizationRoles({ roles: ['roleA', 'roleB'], adminRoles: ['roleA'] });

    expect(registry.isValidRole('roleA')).toBe(true);
    expect(registry.isValidRole('roleB')).toBe(true);
    expect(registry.isAdminRole('roleA')).toBe(true);
    expect(registry.isAdminRole('roleB')).toBe(false);
  });

  it('rejects a role that was not registered, including a near miss', () => {
    const registry = new OrganizationRoles({ roles: ['roleA'], adminRoles: [] });

    expect(registry.isValidRole('rolea')).toBe(false);
    expect(registry.isValidRole('')).toBe(false);
    expect(registry.isAdminRole('roleC')).toBe(false);
  });

  it('lists the roles in registration order', () => {
    const registry = new OrganizationRoles({ roles: ['roleB', 'roleA'], adminRoles: ['roleA'] });

    expect(registry.allRoles()).toEqual(['roleB', 'roleA']);
    expect(registry.allAdminRoles()).toEqual(['roleA']);
  });

  it('is not changed by later changes to the arrays it was given', () => {
    const roles = ['roleA'];
    const registry = new OrganizationRoles({ roles, adminRoles: [] });

    roles.push('roleB');

    expect(registry.isValidRole('roleB')).toBe(false);
  });

  it('throws when the configuration is invalid', () => {
    expect(() => new OrganizationRoles({ roles: [], adminRoles: [] })).toThrow(InvalidOrganizationRolesError);
  });
});

describe('assertValidOrganizationRoles', () => {
  it('accepts admin roles that are a subset of the roles, or none', () => {
    expect(() => {
      assertValidOrganizationRoles({ roles: ['roleA', 'roleB'], adminRoles: ['roleA'] });
    }).not.toThrow();
    expect(() => {
      assertValidOrganizationRoles({ roles: ['roleA'], adminRoles: [] });
    }).not.toThrow();
  });

  it.each([
    ['no roles', { roles: [], adminRoles: [] }],
    ['malformed role', { roles: ['Role A'], adminRoles: [] }],
    ['malformed role', { roles: ['role-a'], adminRoles: [] }],
    ['malformed role', { roles: ['x'.repeat(33)], adminRoles: [] }],
    ['malformed role', { roles: [''], adminRoles: [] }],
    ['repeated role', { roles: ['roleA', 'roleA'], adminRoles: [] }],
    ['repeated admin role', { roles: ['roleA'], adminRoles: ['roleA', 'roleA'] }],
    ['admin role not registered', { roles: ['roleA'], adminRoles: ['roleB'] }],
  ])('rejects %s', (reason, options) => {
    expect(() => {
      assertValidOrganizationRoles(options);
    }).toThrow(`Invalid organization roles: ${reason}`);
  });
});
