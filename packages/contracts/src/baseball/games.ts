import type { ErrorDetails } from '../core/index.js';
import type { ScorerResponse } from './scorers.js';
import type { TeamEntryTeam } from './team-entries.js';
import type { StatusTransitions } from './transitions.js';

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
 * `scheduled` → `postponed` (the date stays, to be defined again), `postponed` → `scheduled`
 * (rescheduled with a new start), and `cancelled` from either, final. The one way back of the domain's
 * statuses: a postponed game returns to the schedule.
 */
export const GAME_STATUS_TRANSITIONS = {
  scheduled: ['postponed', 'cancelled'],
  postponed: ['scheduled', 'cancelled'],
  cancelled: [],
} as const satisfies StatusTransitions<GameStatus>;

/**
 * Limits shared by the API DTOs and the web forms. `reason`: the free text of a postponement, a
 * cancellation or a change of a game; lengths count characters after trimming. `umpires`: how many
 * distinct umpires a game may have (none until they are assigned).
 */
export const GAME_LIMITS = {
  reason: { minLength: 1, maxLength: 300 },
  umpires: { maxItems: 4 },
} as const;

/**
 * Whether `umpireIds` is a valid umpire list of a game: at most `GAME_LIMITS.umpires.maxItems` items and
 * no umpire twice (ids compared in lowercase, as stored). The API answers 400 GAME_UMPIRES_INVALID
 * otherwise; whether each id is an ObjectId is checked apart (400 VALIDATION_FAILED).
 */
export function isValidGameUmpireList(umpireIds: readonly string[]): boolean {
  if (umpireIds.length > GAME_LIMITS.umpires.maxItems) return false;
  return new Set(umpireIds.map((umpireId) => umpireId.toLowerCase())).size === umpireIds.length;
}

/**
 * Minimum minutes between the starts of two `scheduled` games that share a team (in the tournament) or a
 * venue (in the league). Two starts exactly this far apart are allowed. An assumption of the length of
 * a game slot, to confirm with the league; it may become a tournament setting.
 */
export const GAME_MIN_GAP_MINUTES = 120;

/**
 * `details` of `409 GAME_TEAM_BUSY`, `409 GAME_VENUE_BUSY` and `409 GAME_UMPIRE_BUSY`: the `scheduled` game
 * that clashes and its tournament (a venue or umpire clash may be in another tournament of the league),
 * so the client can link to it. Absent when the clash is only found by the unique index of the venue
 * and start.
 */
export interface GameConflictDetails extends ErrorDetails {
  readonly gameId: string;
  readonly tournamentId: string;
}

/** `details` of `409 GAME_UMPIRE_BUSY`: the clashing game, its tournament and the umpire that is busy. */
export interface GameUmpireConflictDetails extends GameConflictDetails {
  readonly umpireId: string;
}

/** An umpire as a game shows it: only its id and name (no position, umpires rotate). */
export interface GameUmpire {
  readonly id: string;
  readonly name: string;
}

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
  /**
   * The distinct umpires of the game with their names, in the order they were assigned, without
   * positions (umpires rotate). Empty until they are assigned; an umpire deactivated later stays.
   */
  readonly umpires: readonly GameUmpire[];
  /**
   * The scorer assigned to the game, only in the responses of the board (organization admin) and a super
   * admin; absent for every other member and when none is assigned. It may be a scorer whose membership
   * was removed after the assignment: it stays until the board changes it.
   */
  readonly scorer?: ScorerResponse;
  /** Changes of the schedule, oldest first; visible to every member of the league. */
  readonly changeHistory: readonly GameChange[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Body of the schedule game endpoint (board): two different team entries of the tournament, the
 * league's wall-clock date (`YYYY-MM-DD`, within the tournament's dates) and time (`HH:mm`), and an
 * active venue of the league. A past date is allowed (a game played before it was entered).
 * `umpireIds`: optional, up to `GAME_LIMITS.umpires.maxItems` distinct active umpires of the league
 * (absent is none). `scorerId`: optional, the user id of an account with a `scorer` membership of the
 * league (absent or `null` is none).
 */
export interface CreateGameRequest {
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  readonly startDate: string;
  readonly startTime: string;
  readonly venueId: string;
  readonly umpireIds?: readonly string[];
  readonly scorerId?: string | null;
}

/**
 * Fields of a game whose change is kept in its `changeHistory` and needs a reason: the schedule (edited
 * with `UpdateGameRequest`) and the status (changed with `ChangeGameStatusRequest`). Stable values: they
 * are stored, so a value is never renamed.
 */
export const GAME_CHANGE_FIELDS = {
  STARTS_AT: 'startsAt',
  VENUE_ID: 'venueId',
  HOME_ENTRY_ID: 'homeEntryId',
  AWAY_ENTRY_ID: 'awayEntryId',
  STATUS: 'status',
} as const;

export type GameChangeField = (typeof GAME_CHANGE_FIELDS)[keyof typeof GAME_CHANGE_FIELDS];

/**
 * One change of one field of a game. `from` and `to` are the previous and the new value: an ISO 8601
 * instant in UTC for `startsAt`, a `GameStatus` for `status`, an id for the others. All the items of one request share `at` and
 * `reason`. Who made the change is stored but never returned.
 */
export interface GameChange {
  /** ISO 8601 instant in UTC. */
  readonly at: string;
  readonly field: GameChangeField;
  readonly from: string;
  readonly to: string;
  /** Trimmed, 1 to `GAME_LIMITS.reason.maxLength` characters. */
  readonly reason: string;
}

/**
 * Body of the edit game endpoint (board): the `revision` the change is based on and at least one field.
 * `startDate` (`YYYY-MM-DD`) and `startTime` (`HH:mm`) are the league's wall clock and come together
 * (both or neither). Changing the start, the venue or a team needs a `reason` (trimmed, 1 to
 * `GAME_LIMITS.reason.maxLength` characters); a field equal to the stored value is no change, and a
 * request without any change returns the game as it is, ignoring the reason.
 *
 * `umpireIds` replaces the whole umpire list (the same rules as when scheduling; `[]` removes them all;
 * the order does not matter). Changing the umpires needs no reason and adds no history item; only an
 * umpire newly added must be active, so one deactivated after it was assigned may stay.
 *
 * `scorerId` sets the scorer (a user id with a `scorer` membership of the league) and `null` removes it;
 * like the umpires it needs no reason and adds no history item. Only a new scorer is checked, so one
 * whose membership was removed later stays while the field is not sent or sent unchanged.
 */
export interface UpdateGameRequest {
  readonly revision: number;
  readonly startDate?: string;
  readonly startTime?: string;
  readonly venueId?: string;
  readonly homeEntryId?: string;
  readonly awayEntryId?: string;
  readonly umpireIds?: readonly string[];
  readonly scorerId?: string | null;
  readonly reason?: string;
}

/**
 * Body of the change status endpoint (board), following `GAME_STATUS_TRANSITIONS`, from the `revision`
 * it read. `reason` is required for every change (trimmed, 1 to `GAME_LIMITS.reason.maxLength`
 * characters). Only a reschedule (`postponed` → `scheduled`) takes the new league `startDate` and
 * `startTime` (both required) and an optional `venueId` (absent keeps the game's venue); postponing and
 * cancelling reject them.
 */
export interface ChangeGameStatusRequest {
  readonly revision: number;
  readonly status: GameStatus;
  readonly reason: string;
  readonly startDate?: string;
  readonly startTime?: string;
  readonly venueId?: string;
}

/** Filter of the game list, next to the pagination: absent `status` lists every game. */
export interface ListGamesQuery {
  readonly status?: GameStatus;
}
