import { Outlet } from 'react-router';

import { isSuperAdmin } from '../../../app/access';
import { ForbiddenPage } from '../../../core/pages/ForbiddenPage';
import { useSession } from '../../../core/session/use-session';
import { leaguePath } from '../league-paths';
import { useLeague } from '../league-context';

/**
 * Parent route of the league screens only a super admin may open (platform administration), inside
 * `LeagueRoute`. Anyone else, the board of the league included, gets the 403 page with a way back to the
 * league, and the screen is never rendered, so it requests nothing. It only decides what the web shows;
 * the API checks every request on its own.
 */
export function RequireSuperAdmin() {
  const league = useLeague();
  const { state } = useSession();
  const allowed = state.status === 'authenticated' && isSuperAdmin(state.me);
  return allowed ? <Outlet /> : <ForbiddenPage appNameKey="app.name" homePath={leaguePath(league.id)} />;
}
