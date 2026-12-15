/** Colors of a team, each one `#rrggbb` (`HEX_COLOR_PATTERN`). */
export interface TeamColors {
  readonly primary: string;
  readonly secondary?: string;
}

/** Text limits shared by the API DTOs and the web forms; lengths count characters after trimming. */
export const TEAM_LIMITS = {
  name: { minLength: 1, maxLength: 60 },
} as const;

/** A team (the club) as the API returns it, dates as ISO 8601 strings in UTC. */
export interface TeamResponse {
  readonly id: string;
  readonly leagueId: string;
  readonly name: string;
  /** Unique in the league (`SLUG_PATTERN`). */
  readonly slug: string;
  readonly colors: TeamColors;
  /** A team is deactivated, never deleted. */
  readonly active: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Body of the create team endpoint (board). New teams start active. */
export interface CreateTeamRequest {
  readonly name: string;
  readonly slug: string;
  readonly colors: TeamColors;
}

/** Body of the update team endpoint: any field of the create body plus `active`, at least one present. */
export type UpdateTeamRequest = Partial<CreateTeamRequest & { readonly active: boolean }>;
