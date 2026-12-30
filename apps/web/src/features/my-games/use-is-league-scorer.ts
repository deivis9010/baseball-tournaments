import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import type { MeResponse } from '@baseball-tournaments/contracts/core';

import { useSession } from '../../core/session/use-session';
import { useLeague } from '../leagues/league-context';

/**
 * Whether the account holds a `scorer` membership in the league, the only role with games of its own to
 * capture. A super admin without it is not a scorer. It only decides what the web shows; the API checks
 * every request on its own.
 */
export function isScorerOf(me: MeResponse, leagueId: string): boolean {
  return me.memberships.some(({ organizationId, role }) => organizationId === leagueId && role === LEAGUE_ROLES.SCORER);
}

/** `isScorerOf` for the signed-in account and the league of the current screen. */
export function useIsLeagueScorer(): boolean {
  const { state } = useSession();
  const league = useLeague();
  return state.status === 'authenticated' && isScorerOf(state.me, league.id);
}
