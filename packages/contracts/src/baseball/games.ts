import type { TeamEntryTeam } from './team-entries.js';

/**
 * Status of a game. Stable lowercase values: they are stored, so a value is never renamed. Only the
 * scheduling statuses exist today; the capture statuses (`submitted`, `inReview`, `published`,
 * `suspended`) come with the results, so the set grows without changing the stored values.
 */
export const GAME_STATUSES = {
  SCHEDULED: 'scheduled',
  POSTPONED: 'postponed',
  CANCELLED: 'cancelled',
} as const;

export type GameStatus = (typeof GAME_STATUSES)[keyof typeof GAME_STATUSES];

/**
 * Limits shared by the API DTOs and the web forms. `reason`: the free text of a postponement, a
 * cancellation or a change of a game; lengths count characters after trimming.
 */
export const GAME_LIMITS = {
  reason: { minLength: 1, maxLength: 300 },
} as const;

/** The venue as a game shows it. */
export interface GameVenue {
  readonly id: string;
  readonly name: string;
}

/** One side of a game: the team entry of the tournament and its team, to draw its name and colors. */
export interface GameSide {
  readonly entryId: string;
  readonly team: TeamEntryTeam;
}

/**
 * A game of a tournament as the API returns it. `startsAt` is the instant in UTC (ISO 8601);
 * `startDate` (`YYYY-MM-DD`) and `startTime` (`HH:mm`) are the same moment on the league's wall clock,
 * computed by the API, so no client converts time zones. `revision` grows by one with every change of
 * the game; a change sends back the one it read.
 */
export interface GameResponse {
  readonly id: string;
  readonly leagueId: string;
  readonly tournamentId: string;
  readonly status: GameStatus;
  readonly revision: number;
  readonly startsAt: string;
  readonly startDate: string;
  readonly startTime: string;
  readonly venue: GameVenue;
  readonly home: GameSide;
  readonly away: GameSide;
  /** Ids of the distinct umpires of the game, without positions (umpires rotate). Empty until they are assigned. */
  readonly umpires: readonly string[];
  /** Changes of the schedule, oldest first. Always empty until games can be changed. */
  readonly changeHistory: readonly [];
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Body of the schedule game endpoint (board): two different team entries of the tournament, the
 * league's wall-clock date (`YYYY-MM-DD`, within the tournament's dates) and time (`HH:mm`), and an
 * active venue of the league. A past date is allowed (a game played before it was entered).
 */
export interface CreateGameRequest {
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  readonly startDate: string;
  readonly startTime: string;
  readonly venueId: string;
}

/** Filter of the game list, next to the pagination: absent `status` lists every game. */
export interface ListGamesQuery {
  readonly status?: GameStatus;
}
