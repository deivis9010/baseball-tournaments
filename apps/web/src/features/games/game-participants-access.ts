import { type GameResponse, LEAGUE_ROLES, LEAGUE_SCOPE_TYPES } from '@baseball-tournaments/contracts/baseball';
import type { MeResponse } from '@baseball-tournaments/contracts/core';

import { canManageLeague } from '../leagues/use-can-manage-league';
import { isScorerOf } from '../my-games/use-is-league-scorer';

/**
 * Whether the account may read who played `game` (`GET …/participants`): the board or a super admin, a
 * scorer of the league, or a manager of one of its two teams (a `manager` membership scoped to that team).
 * Only decides whether the web offers the list; the API checks every request on its own.
 */
export function canSeeGameParticipants(me: MeResponse, leagueId: string, game: Pick<GameResponse, 'home' | 'away'>) {
  if (canManageLeague(me, leagueId) || isScorerOf(me, leagueId)) {
    return true;
  }
  const teams = [game.home.team.id, game.away.team.id];
  return me.memberships.some(
    ({ organizationId, role, scope }) =>
      organizationId === leagueId &&
      role === LEAGUE_ROLES.MANAGER &&
      scope?.type === LEAGUE_SCOPE_TYPES.TEAM &&
      teams.includes(scope.id),
  );
}
