import { LEAGUE_ROLES, LEAGUE_SCOPE_TYPES } from '@baseball-tournaments/contracts/baseball';
import type { MeResponse } from '@baseball-tournaments/contracts/core';

import { canManageLeague } from '../leagues/use-can-manage-league';

/**
 * Whether the account manages `teamId` in the league: a `manager` membership scoped to that team. It only
 * decides what the web shows; the API checks every request on its own.
 */
export function isManagerOfTeam(me: MeResponse, leagueId: string, teamId: string): boolean {
  return me.memberships.some(
    ({ organizationId, role, scope }) =>
      organizationId === leagueId &&
      role === LEAGUE_ROLES.MANAGER &&
      scope?.type === LEAGUE_SCOPE_TYPES.TEAM &&
      scope.id === teamId,
  );
}

/** Who proposes players for a team's roster: the board (or a super admin) and the team's managers. */
export function canProposeForTeam(me: MeResponse, leagueId: string, teamId: string): boolean {
  return canManageLeague(me, leagueId) || isManagerOfTeam(me, leagueId, teamId);
}

/** Who reads a team's roster: the board, the scorers and the team's managers (not other managers). */
export function canReadTeamRoster(me: MeResponse, leagueId: string, teamId: string): boolean {
  return (
    canProposeForTeam(me, leagueId, teamId) ||
    me.memberships.some(({ organizationId, role }) => organizationId === leagueId && role === LEAGUE_ROLES.SCORER)
  );
}
