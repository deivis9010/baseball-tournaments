import type { SeasonStatus } from '@baseball-tournaments/contracts/baseball';

/*
 * Plain types shared by the layers of the `seasons` module. They live apart from the repository so
 * the DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** A season as the rest of the app sees it: a plain object, ids as strings, no Mongoose types. */
export interface SeasonRecord {
  readonly id: string;
  /** The league (organization) the season belongs to; set on creation, never changed. */
  readonly leagueId: string;
  /** Optional label; absent when the season has none (never `''` or `null`). */
  readonly name?: string;
  /** The calendar year; unique in the league and fixed once created. */
  readonly year: number;
  readonly status: SeasonStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Fields of a new season; it always starts `planned`. An absent `name` means "no label". */
export interface CreateSeasonInput {
  readonly name?: string;
  readonly year: number;
}

/** What the repository stores for a new season: the input plus the league from the route. */
export interface CreateSeasonData extends CreateSeasonInput {
  readonly leagueId: string;
}

/**
 * Changes of an update. `name` has three states: absent keeps it, a value sets it and `null` removes
 * it. The DTO mapper turns an empty (trimmed) string into `null`; the HTTP body itself rejects `null`.
 */
export interface UpdateSeasonInput {
  readonly name?: string | null;
}

/** Filter of the list: absent `status` lists every season. */
export interface SeasonListFilter {
  readonly status?: SeasonStatus;
}
