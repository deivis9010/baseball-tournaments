import type { TournamentStatus } from './tournaments.js';
import type { TeamColors } from './teams.js';

/**
 * Body of the assign manager endpoint (board): the email of an existing, active account. The account
 * gets the `manager` role scoped to the team of the route. Accounts are created by a super admin only.
 */
export interface AssignTeamManagerRequest {
  readonly email: string;
}

/**
 * The account a board member finds by email before assigning it (`GET .../managers/candidate`): an active
 * account, so the answer `404 USER_NOT_FOUND` is the same for a missing and a deactivated one.
 */
export interface TeamManagerCandidateResponse {
  readonly userId: string;
  readonly email: string;
  /** Absent when the account has no display name. */
  readonly displayName?: string;
}

/**
 * A manager of a team as the board sees it: the membership id (to remove it), the account and when the
 * role was given, as an ISO 8601 string in UTC. Only the board of the team's league reads it.
 */
export interface TeamManagerResponse {
  /** Id of the membership, the one the remove endpoint takes. */
  readonly id: string;
  readonly userId: string;
  readonly email: string;
  /** Absent when the account has no display name. */
  readonly displayName?: string;
  /** `false` when the account is deactivated: it keeps the role but cannot sign in. */
  readonly accountActive: boolean;
  readonly createdAt: string;
}

/** A tournament a managed team is registered in, while it is a draft or active. */
export interface MyTeamTournament {
  /** Id of the team entry (the registration). */
  readonly teamEntryId: string;
  readonly tournamentId: string;
  readonly name: string;
  readonly status: TournamentStatus;
  /** Calendar date `YYYY-MM-DD` of the registration, in the league's time zone. */
  readonly joinedOn: string;
}

/**
 * A team the signed-in account manages in the league (`GET .../my-teams`), with the open tournaments
 * (draft or active) it is registered in, sorted by name. Only teams of the account's own `manager`
 * memberships appear, whatever its other roles.
 */
export interface MyTeamResponse {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly colors: TeamColors;
  readonly active: boolean;
  readonly tournaments: readonly MyTeamTournament[];
}
