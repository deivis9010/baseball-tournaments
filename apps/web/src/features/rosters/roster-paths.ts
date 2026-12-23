import { tournamentTeamsPath } from '../tournaments/tournament-labels';

/** Route param that carries the team entry id on the roster screen. */
export const TEAM_ENTRY_ID_PARAM = 'teamEntryId';

/** Last segment of the roster screen, under `tournaments/:tournamentId/teams/:teamEntryId`. */
export const ROSTER_SEGMENT = 'roster';

/** Path of the roster screen of a team entry. Ids are encoded: they come from the address. */
export function rosterPath(leagueId: string, tournamentId: string, teamEntryId: string): string {
  return `${tournamentTeamsPath(leagueId, tournamentId)}/${encodeURIComponent(teamEntryId)}/${ROSTER_SEGMENT}`;
}
