import type { StatusTransitions } from './transitions.js';

/**
 * Status of a season. Stable lowercase values: they are stored, so a value is never renamed once
 * released. The board closes a season by hand; nothing closes it on its own.
 */
export const SEASON_STATUSES = {
  PLANNED: 'planned',
  ACTIVE: 'active',
  FINISHED: 'finished',
} as const;

export type SeasonStatus = (typeof SEASON_STATUSES)[keyof typeof SEASON_STATUSES];

/** `planned` → `active` → `finished`, no way back. A `finished` season accepts no new tournaments. */
export const SEASON_STATUS_TRANSITIONS = {
  planned: ['active'],
  active: ['finished'],
  finished: [],
} as const satisfies StatusTransitions<SeasonStatus>;

/** Range of `year` the API and the web accept for a season. */
export const SEASON_YEAR_LIMITS = {
  min: 2000,
  max: 2100,
} as const;

/** Text limits shared by the API DTOs and the web forms; lengths count characters after trimming. */
export const SEASON_LIMITS = {
  name: { minLength: 1, maxLength: 60 },
} as const;

/**
 * A season (one calendar year of the league) as the API returns it, dates as ISO 8601 strings in UTC.
 * The year identifies the season; `name` is an optional label (not unique). Without one, the web shows
 * a translated default built from the year ("Season 2026"); the API never stores a generated name.
 */
export interface SeasonResponse {
  readonly id: string;
  readonly leagueId: string;
  /** Absent when the season has no label (never `''` or `null`). */
  readonly name?: string;
  /** Unique in the league, inside `SEASON_YEAR_LIMITS`. */
  readonly year: number;
  readonly status: SeasonStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Body of the create season endpoint (board). New seasons start `planned`; an empty `name` means none. */
export interface CreateSeasonRequest {
  readonly name?: string;
  readonly year: number;
}

/**
 * Body of the update season endpoint. The year is fixed once created; the status has its own endpoint.
 * An empty `name` (after trimming) removes the label.
 */
export interface UpdateSeasonRequest {
  readonly name?: string;
}
