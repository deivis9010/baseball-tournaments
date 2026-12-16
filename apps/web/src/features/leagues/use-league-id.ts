import { useParams } from 'react-router';

import { LEAGUE_ID_PARAM } from './league-paths';

/**
 * Id of the league in the address (`/admin/leagues/:leagueId/...`). Only for components rendered
 * under `LEAGUE_ROUTE`: anywhere else it throws, because a league screen without a league is a bug.
 */
export function useLeagueId(): string {
  const params = useParams();
  const leagueId = params[LEAGUE_ID_PARAM];
  if (leagueId === undefined || leagueId === '') {
    throw new Error('useLeagueId must be used under the league route (/admin/leagues/:leagueId).');
  }
  return leagueId;
}
