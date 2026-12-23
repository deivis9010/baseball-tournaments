import type { OrganizationRolesOptions } from './organizations.types';

/**
 * Shape of a role name: a lowercase-led camelCase identifier, at most 32 characters (`board`,
 * `teamManager`). Short and narrow, so a role cannot carry a sentence or personal data. The schema
 * applies it too, as a second line.
 */
export const ORGANIZATION_ROLE_PATTERN = /^[a-z][A-Za-z0-9]{0,31}$/;

/** Constraint reported in `details.fields[].constraints` when a role is not registered. */
export const ORGANIZATION_ROLE_CONSTRAINT = 'isOrganizationRole';

/**
 * A role configuration that cannot work. It is thrown while the app starts (the composition root
 * passes the roles), so a bad configuration stops the app instead of failing on a request.
 */
export class InvalidOrganizationRolesError extends Error {
  override readonly name = 'InvalidOrganizationRolesError';

  constructor(reason: string) {
    super(`Invalid organization roles: ${reason}`);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * The organization roles registered by the composition root. For the core a role is an opaque
 * string; this registry is the only place that says which ones exist and which ones administer an
 * organization (OWASP A06: the domain decides, the core validates at the boundary).
 *
 * A plain class that is also its own injection token, like `Clock`. Guards and services inject
 * `OrganizationRoles` and ask `isValidRole` / `isAdminRole` / `isDelegableRole`.
 *
 * Delegable roles are the ones an organization admin may grant and revoke inside its own organization
 * (through a domain endpoint that decides the scope); every other role is granted by a super admin only.
 */
export class OrganizationRoles {
  private readonly roles: ReadonlySet<string>;
  private readonly adminRoles: ReadonlySet<string>;
  private readonly delegableRoles: ReadonlySet<string>;

  /** @throws InvalidOrganizationRolesError when `options` break a rule of `assertValidOrganizationRoles`. */
  constructor(options: OrganizationRolesOptions) {
    assertValidOrganizationRoles(options);
    this.roles = new Set(options.roles);
    this.adminRoles = new Set(options.adminRoles);
    this.delegableRoles = new Set(options.delegableRoles ?? []);
  }

  isValidRole(role: string): boolean {
    return this.roles.has(role);
  }

  isAdminRole(role: string): boolean {
    return this.adminRoles.has(role);
  }

  /** True when an organization admin may grant and revoke `role` (never an admin role). */
  isDelegableRole(role: string): boolean {
    return this.delegableRoles.has(role);
  }

  /** Every registered role, in registration order. */
  allRoles(): readonly string[] {
    return [...this.roles];
  }

  /** The roles that administer an organization, in registration order. */
  allAdminRoles(): readonly string[] {
    return [...this.adminRoles];
  }

  /** The roles an organization admin may grant, in registration order. */
  allDelegableRoles(): readonly string[] {
    return [...this.delegableRoles];
  }
}

/**
 * Rules of a role configuration: at least one role, every role a short identifier
 * (`ORGANIZATION_ROLE_PATTERN`), no repeated role, and every admin role registered as a role. Delegable
 * roles (optional) are registered, not repeated and never an admin role: an admin may not create other
 * admins. The messages name the rule only.
 */
export function assertValidOrganizationRoles(options: OrganizationRolesOptions): void {
  const { roles, adminRoles, delegableRoles = [] } = options;
  if (roles.length === 0) throw new InvalidOrganizationRolesError('no roles');
  if (!roles.every((role) => ORGANIZATION_ROLE_PATTERN.test(role))) {
    throw new InvalidOrganizationRolesError('malformed role');
  }
  if (new Set(roles).size !== roles.length) throw new InvalidOrganizationRolesError('repeated role');
  if (new Set(adminRoles).size !== adminRoles.length) throw new InvalidOrganizationRolesError('repeated admin role');
  const registered = new Set(roles);
  if (!adminRoles.every((role) => registered.has(role))) {
    throw new InvalidOrganizationRolesError('admin role not registered');
  }
  if (new Set(delegableRoles).size !== delegableRoles.length) {
    throw new InvalidOrganizationRolesError('repeated delegable role');
  }
  if (!delegableRoles.every((role) => registered.has(role))) {
    throw new InvalidOrganizationRolesError('delegable role not registered');
  }
  if (delegableRoles.some((role) => adminRoles.includes(role))) {
    throw new InvalidOrganizationRolesError('delegable role is an admin role');
  }
}
