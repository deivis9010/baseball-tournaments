import { Outlet } from 'react-router';

import { ForbiddenPage } from '../../../core/pages/ForbiddenPage';
import { leaguePath } from '../league-paths';
import { useLeague } from '../league-context';
import { useCanManageLeague } from '../use-can-manage-league';

/**
 * Parent route of the league screens only the board (or a super admin) may open, inside `LeagueRoute`.
 * Anyone else gets the 403 page, with a way back to the league, and the screen is never rendered, so it
 * requests nothing. It only decides what the web shows; the API checks every request on its own.
 */
export function RequireLeagueManager() {
  const league = useLeague();
  const canManage = useCanManageLeague();
  return canManage ? <Outlet /> : <ForbiddenPage appNameKey="app.name" homePath={leaguePath(league.id)} />;
}
