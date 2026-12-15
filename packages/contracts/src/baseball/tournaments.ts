import type { SettingsChange, TournamentSettings } from './tournament-settings.js';
import type { StatusTransitions } from './transitions.js';

/** Sport of a tournament. Stable lowercase values: they are stored, so a value is never renamed. */
export const SPORTS = {
  BASEBALL: 'baseball',
} as const;

export type Sport = (typeof SPORTS)[keyof typeof SPORTS];

/** Status of a tournament. Stable lowercase values: they are stored, so a value is never renamed. */
export const TOURNAMENT_STATUSES = {
  DRAFT: 'draft',
  ACTIVE: 'active',
  FINISHED: 'finished',
  CANCELLED: 'cancelled',
} as const;

export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[keyof typeof TOURNAMENT_STATUSES];

/** `draft` → `active` → `finished`, plus `cancelled` from `draft` or `active`. No way back. */
export const TOURNAMENT_STATUS_TRANSITIONS = {
  draft: ['active', 'cancelled'],
  active: ['finished', 'cancelled'],
  finished: [],
  cancelled: [],
} as const satisfies StatusTransitions<TournamentStatus>;

/** Text limits shared by the API DTOs and the web forms; lengths count characters after trimming. */
export const TOURNAMENT_LIMITS = {
  name: { minLength: 1, maxLength: 80 },
} as const;

/**
 * A tournament (one category in one season) as the API returns it. `startsOn` and `endsOn` are
 * calendar dates `YYYY-MM-DD` in the league's calendar; `createdAt` and `updatedAt` are ISO 8601
 * instants in UTC.
 */
export interface TournamentResponse {
  readonly id: string;
  readonly leagueId: string;
  readonly seasonId: string;
  readonly categoryId: string;
  readonly name: string;
  /** Unique in the league (`SLUG_PATTERN`). */
  readonly slug: string;
  readonly sport: Sport;
  readonly status: TournamentStatus;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly settings: TournamentSettings;
  /** Settings changes, oldest first. */
  readonly changeHistory: readonly SettingsChange[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Body of the create tournament endpoint (board). The tournament starts as a `draft` with
 * `DEFAULT_TOURNAMENT_SETTINGS`. The dates must pass `validateTournamentDates` for the season's year,
 * and the season must not be `finished`.
 */
export interface CreateTournamentRequest {
  readonly seasonId: string;
  readonly categoryId: string;
  readonly name: string;
  readonly slug: string;
  readonly startsOn: string;
  readonly endsOn: string;
}

/**
 * Body of the update tournament endpoint: any field of the create body except the season, at least
 * one present. Settings and status have their own endpoints.
 */
export type UpdateTournamentRequest = Partial<Omit<CreateTournamentRequest, 'seasonId'>>;
