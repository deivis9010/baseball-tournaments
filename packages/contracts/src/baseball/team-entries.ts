import type { TeamColors } from './teams.js';

/**
 * Status of a team's registration in a tournament. Stable lowercase values: they are stored, so a
 * value is never renamed. Only `active` exists today; `disqualified` (a withdrawn team) comes with the
 * withdrawal, so the set grows without changing the stored values.
 */
export const TEAM_ENTRY_STATUSES = {
  ACTIVE: 'active',
} as const;

export type TeamEntryStatus = (typeof TEAM_ENTRY_STATUSES)[keyof typeof TEAM_ENTRY_STATUSES];

/** The registered team as an entry shows it: enough to draw its name and colors without another request. */
export interface TeamEntryTeam {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly colors: TeamColors;
}

/** A team registered in a tournament (a team entry) as the API returns it, dates as ISO 8601 strings in UTC. */
export interface TeamEntryResponse {
  readonly id: string;
  readonly leagueId: string;
  readonly tournamentId: string;
  readonly teamId: string;
  /** Calendar date `YYYY-MM-DD` of the registration, in the league's time zone. */
  readonly joinedOn: string;
  readonly status: TeamEntryStatus;
  readonly team: TeamEntryTeam;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Body of the register team endpoint (board): an active team of the league, registered once per tournament. */
export interface CreateTeamEntryRequest {
  readonly teamId: string;
}
