import { LEAGUE_ROLES, LEAGUE_SCOPE_TYPES } from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES, PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';

/**
 * Who may act on one team of a league (OWASP A01). The route policies only prove a role in the league;
 * a `manager` membership is scoped to one team (`{ type: 'team', id }`), and narrowing to that scope is
 * this service's job, called by the domain services that write or read a team's own data (rosters).
 *
 * It reads only the memberships the session guard loaded on this request, so a new or removed manager
 * membership takes effect on the next request. Ids are compared in their canonical form (lowercase hex),
 * the form the scope is stored in.
 *
 * It never says whether a team exists: a team of another league stays a 404 because every repository
 * filters by the route's `leagueId`.
 */
@Injectable()
export class TeamAccessService {
  /**
   * The teams the account manages in `leagueId`: the scope ids of its `manager` memberships there with a
   * `team` scope, each once, in membership order. A manager membership without a scope, or with another
   * scope type, gives no team; other roles give none either (a board member sees every team elsewhere).
   */
  managedTeamIds(user: AuthenticatedUser, leagueId: string): string[] {
    const league = leagueId.toLowerCase();
    const ids = user.memberships
      .filter(
        ({ organizationId, role, scope }) =>
          organizationId === league && role === LEAGUE_ROLES.MANAGER && scope?.type === LEAGUE_SCOPE_TYPES.TEAM,
      )
      .flatMap(({ scope }) => (scope === undefined ? [] : [scope.id.toLowerCase()]));
    return [...new Set(ids)];
  }

  /** True for a super admin or a board member of `leagueId`: they act on every team of the league. */
  canManageEveryTeam(user: AuthenticatedUser, leagueId: string): boolean {
    const league = leagueId.toLowerCase();
    return (
      user.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN) ||
      user.memberships.some(({ organizationId, role }) => organizationId === league && role === LEAGUE_ROLES.BOARD)
    );
  }

  /**
   * Passes for a super admin, a board member or a scorer of the league (they read every team's roster),
   * or a manager of `teamId` in that league; anyone else → 403 FORBIDDEN. The caller still reads the
   * team filtered by the league (404 otherwise).
   */
  assertCanReadTeam(user: AuthenticatedUser, leagueId: string, teamId: string): void {
    if (this.canReadEveryTeam(user, leagueId)) return;
    this.assertCanManageTeam(user, leagueId, teamId);
  }

  /** True for a super admin, a board member or a scorer of `leagueId`: they read every team's roster. */
  canReadEveryTeam(user: AuthenticatedUser, leagueId: string): boolean {
    const league = leagueId.toLowerCase();
    return (
      this.canManageEveryTeam(user, leagueId) ||
      user.memberships.some(({ organizationId, role }) => organizationId === league && role === LEAGUE_ROLES.SCORER)
    );
  }

  /**
   * Passes for a super admin, a board member of the league, or a manager of `teamId` in that league;
   * anyone else → 403 FORBIDDEN. The caller still reads the team filtered by the league (404 otherwise).
   */
  assertCanManageTeam(user: AuthenticatedUser, leagueId: string, teamId: string): void {
    if (this.canManageEveryTeam(user, leagueId)) return;
    if (this.managedTeamIds(user, leagueId).includes(teamId.toLowerCase())) return;
    throw new AppError(ERROR_CODES.FORBIDDEN, HttpStatus.FORBIDDEN);
  }
}
