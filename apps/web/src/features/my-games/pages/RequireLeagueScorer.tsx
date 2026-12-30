import { Outlet } from 'react-router';

import { ForbiddenPage } from '../../../core/pages/ForbiddenPage';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import { useIsLeagueScorer } from '../use-is-league-scorer';

/**
 * Parent route of the league screens only a scorer of the league may open, inside `LeagueRoute`. Anyone
 * else (the board, a manager, a super admin without the role) gets the 403 page, with a way back to the
 * league, and the screen is never rendered, so it requests nothing. The API checks every request again.
 */
export function RequireLeagueScorer() {
  const league = useLeague();
  const isScorer = useIsLeagueScorer();
  return isScorer ? <Outlet /> : <ForbiddenPage appNameKey="app.name" homePath={leaguePath(league.id)} />;
}
