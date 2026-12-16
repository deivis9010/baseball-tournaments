import type { TeamColors } from '@baseball-tournaments/contracts/baseball';

/*
 * Plain types shared by the layers of the `teams` module. They live apart from the repository so the
 * DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** A team as the rest of the app sees it: a plain object, ids as strings, no Mongoose types. */
export interface TeamRecord {
  readonly id: string;
  /** The league (organization) the team belongs to; set on creation, never changed. */
  readonly leagueId: string;
  readonly name: string;
  readonly slug: string;
  /** Always lowercase `#rrggbb`; `secondary` is absent when the team has none. */
  readonly colors: TeamColors;
  readonly active: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Fields of a new team; it always starts active. Colors arrive already lowercase. */
export interface CreateTeamInput {
  readonly name: string;
  readonly slug: string;
  readonly colors: TeamColors;
}

/** What the repository stores for a new team: the input plus the league from the route. */
export interface CreateTeamData extends CreateTeamInput {
  readonly leagueId: string;
}

/**
 * Changes of an update: absent keeps the value, a value sets it. `colors` replaces the whole object,
 * so colors without `secondary` remove the stored secondary color.
 */
export interface UpdateTeamInput {
  readonly name?: string;
  readonly slug?: string;
  readonly colors?: TeamColors;
  readonly active?: boolean;
}

/** Filter of the list: absent `active` lists every team. */
export interface TeamListFilter {
  readonly active?: boolean;
}
