/**
 * A scorer of the league as the board sees it (`GET /api/organizations/:organizationId/scorers`, and the
 * `scorer` of a game): the account of an active `scorer` membership. Board and super admin only: it
 * carries the email, the same exposure the board already has for its team managers.
 */
export interface ScorerResponse {
  readonly userId: string;
  /** Absent when the account has no display name. */
  readonly displayName?: string;
  readonly email: string;
}
