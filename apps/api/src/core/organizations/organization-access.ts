import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import type { OrganizationRoles } from './organization-roles';

/** The part of the caller that decides access to an organization. */
export type OrganizationAccessSubject = Pick<AuthenticatedUser, 'platformRoles' | 'memberships'>;

/**
 * True when `user` is a super admin (any organization) or holds, in `organizationId`, a membership
 * whose role passes `roleMatches`. The memberships of the session are already active ones only.
 * The access guard applies it to every organization policy.
 */
export function holdsOrganizationRole(
  user: OrganizationAccessSubject,
  organizationId: string,
  roleMatches: (role: string) => boolean,
): boolean {
  if (user.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN)) return true;
  return user.memberships.some(
    (membership) => membership.organizationId === organizationId && roleMatches(membership.role),
  );
}

/**
 * True when `user` passes `@OrganizationAdmin()` on `organizationId`: a super admin, or a membership
 * there with an admin role of the `OrganizationRoles` registry. The single source of that rule, for
 * the access guard and for controllers that redact a response by audience.
 */
export function isOrganizationAdmin(
  user: OrganizationAccessSubject,
  organizationId: string,
  roles: OrganizationRoles,
): boolean {
  return holdsOrganizationRole(user, organizationId, (role) => roles.isAdminRole(role));
}
