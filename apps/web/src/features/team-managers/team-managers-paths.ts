import { leaguePath } from '../leagues/league-paths';

/** Route param that carries the team id on the screens of one team. */
export const TEAM_ID_PARAM = 'teamId';

/** Last segment of the managers screen of a team, under `teams/:teamId`. */
export const MANAGERS_SEGMENT = 'managers';

/** Path of the managers screen of a team (board). Ids are encoded: they come from the address. */
export function teamManagersPath(leagueId: string, teamId: string): string {
  return `${leaguePath(leagueId, 'teams')}/${encodeURIComponent(teamId)}/${MANAGERS_SEGMENT}`;
}
