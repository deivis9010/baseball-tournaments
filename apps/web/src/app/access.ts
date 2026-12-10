import { type MeResponse, PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';

/**
 * Who may open the administration area: a super admin or an account with at least one role in an
 * organization. It only decides what the web shows; the API checks each request on its own.
 */
export function canUseAdministration(me: MeResponse): boolean {
  return me.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN) || me.memberships.length > 0;
}
