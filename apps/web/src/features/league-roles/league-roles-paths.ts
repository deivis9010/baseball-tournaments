import { leaguePath } from '../leagues/league-paths';

/** Last segment of the roles screen of a league, under the league route. */
export const ROLES_SEGMENT = 'roles';

/** Path of the roles screen of a league (super admin). The id is encoded: it comes from the address. */
export function leagueRolesPath(leagueId: string): string {
  return `${leaguePath(leagueId)}/${ROLES_SEGMENT}`;
}
