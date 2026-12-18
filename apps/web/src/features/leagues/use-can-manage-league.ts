import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { type MeResponse, PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';

import { useSession } from '../../core/session/use-session';
import { useLeague } from './league-context';

/**
 * Whether the account may change the league's data: a super admin, or a `board` membership in that
 * league (the API's admin role). Scorers and managers only read. It only decides what the web shows;
 * the API checks every request on its own.
 */
export function canManageLeague(me: MeResponse, leagueId: string): boolean {
  return (
    me.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN) ||
    me.memberships.some(({ organizationId, role }) => organizationId === leagueId && role === LEAGUE_ROLES.BOARD)
  );
}

/** `canManageLeague` for the signed-in account and the league of the current screen. */
export function useCanManageLeague(): boolean {
  const { state } = useSession();
  const league = useLeague();
  return state.status === 'authenticated' && canManageLeague(state.me, league.id);
}
