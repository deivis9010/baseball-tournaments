import type { Membership } from '../core/index.js';

/**
 * Roles an account can hold inside a league (the generic organization). Stable camelCase values:
 * they are stored with the membership, so a value is never renamed once released.
 * `visitor` is not here on purpose: a visitor has no account, so it is never stored as a role.
 */
export const LEAGUE_ROLES = {
  BOARD: 'board',
  SCORER: 'scorer',
  /** Scoped to one team: the membership `scope` is `{ type: 'team', id }`. */
  MANAGER: 'manager',
} as const;

export type LeagueRole = (typeof LEAGUE_ROLES)[keyof typeof LEAGUE_ROLES];

/** A role held by an account inside one league. */
export type LeagueMembership = Membership<LeagueRole>;

/**
 * Scope types of the league memberships (the generic `MembershipScope.type`). Stable camelCase values:
 * they are stored with the membership. A `manager` membership is always scoped to one team.
 */
export const LEAGUE_SCOPE_TYPES = {
  TEAM: 'team',
} as const;

export type LeagueScopeType = (typeof LEAGUE_SCOPE_TYPES)[keyof typeof LEAGUE_SCOPE_TYPES];
