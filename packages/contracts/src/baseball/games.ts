import type { ErrorDetails } from '../core/index.js';
import type { GameResultTiebreak, GameResultType } from './game-reports.js';
import type { ScorerResponse } from './scorers.js';
import type { TeamEntryTeam } from './team-entries.js';
import type { StatusTransitions } from './transitions.js';

/**
 * Status of a game. Stable lowercase values: they are stored, so a value is never renamed. The
 * scheduling statuses (`scheduled`, `postponed`, `cancelled`) move along `GAME_STATUS_TRANSITIONS`; the
 * result statuses (`submitted`, `returned`, `published`) move along `GAME_RESULT_TRANSITIONS`, once the
 * assigned scorer captures the result and the board reviews it.
 */
export const GAME_STATUSES = {
  SCHEDULED: 'scheduled',
  POSTPONED: 'postponed',
  CANCELLED: 'cancelled',
  SUBMITTED: 'submitted',
  RETURNED: 'returned',
  PUBLISHED: 'published',
} as const;

export type GameStatus = (typeof GAME_STATUSES)[keyof typeof GAME_STATUSES];

/**
 * The statuses of a game whose result is in the review flow (captured, sent back or published). Its
 * schedule is locked: editing it, changing its status, its umpires or its scorer answers 409
 * GAME_RESULT_LOCKED. One exception: the board may replace the scorer of a `returned` game (a request
 * with only a new `scorerId`), so someone can resubmit it.
 */
export const GAME_RESULT_STATUSES = [
  GAME_STATUSES.SUBMITTED,
  GAME_STATUSES.RETURNED,
  GAME_STATUSES.PUBLISHED,
] as const satisfies readonly GameStatus[];

/** Whether the game's result is in the review flow, so its schedule no longer changes. */
export function isGameResultLocked(status: GameStatus): boolean {
  return (GAME_RESULT_STATUSES as readonly GameStatus[]).includes(status);
}

/**
 * The schedule moves of the board (the change status endpoint): `scheduled` → `postponed` (the date
 * stays, to be defined again), `postponed` → `scheduled` (rescheduled with a new start), and `cancelled`
 * from either, final. The one way back of the domain's statuses: a postponed game returns to the
 * schedule. It never reaches nor leaves a result status: those follow `GAME_RESULT_TRANSITIONS`.
 */
export const GAME_STATUS_TRANSITIONS = {
  scheduled: ['postponed', 'cancelled'],
  postponed: ['scheduled', 'cancelled'],
  cancelled: [],
  submitted: [],
  returned: [],
  published: [],
} as const satisfies StatusTransitions<GameStatus>;

/**
 * The moves of the result flow, kept apart from the schedule moves because the scorer captures and the
 * board reviews: the scorer submits the result of a `scheduled` game, the board returns it with a comment
 * or publishes it, and a returned result is submitted again. `published` is final.
 */
export const GAME_RESULT_TRANSITIONS = {
  scheduled: ['submitted'],
  postponed: [],
  cancelled: [],
  submitted: ['returned', 'published'],
  returned: ['submitted'],
  published: [],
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

/**
 * The result of a published game as every member sees it: the score, the innings, how it ended, the team
 * entry that won (more runs, or the coin toss on a tie) and, on a tie, how it was decided.
 */
export interface PublishedGameResult {
  readonly homeRuns: number;
  readonly awayRuns: number;
  readonly inningsPlayed: number;
  readonly type: GameResultType;
  readonly winnerEntryId: string;
  readonly tiebreak?: GameResultTiebreak;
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
  /**
   * The published result, visible to every member of the league; absent until the board publishes it
   * (a captured, submitted or returned result stays with the board and the assigned scorer).
   */
  readonly result?: PublishedGameResult;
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
 * with `UpdateGameRequest`), the status (changed with `ChangeGameStatusRequest`) and the published result
 * (corrected by the board, `CorrectGameReportRequest`). Stable values: they are stored, so a value is never
 * renamed.
 */
export const GAME_CHANGE_FIELDS = {
  STARTS_AT: 'startsAt',
  VENUE_ID: 'venueId',
  HOME_ENTRY_ID: 'homeEntryId',
  AWAY_ENTRY_ID: 'awayEntryId',
  STATUS: 'status',
  RESULT: 'result',
} as const;

export type GameChangeField = (typeof GAME_CHANGE_FIELDS)[keyof typeof GAME_CHANGE_FIELDS];

/**
 * The `reason` of the history items the result flow writes (not typed by a person): a stable code the web
 * translates. Stored, so a value is never renamed.
 */
export const GAME_RESULT_CHANGE_REASONS = {
  SUBMITTED: 'resultSubmitted',
  RETURNED: 'resultReturned',
  PUBLISHED: 'resultPublished',
  CORRECTED: 'resultCorrected',
} as const;

export type GameResultChangeReason = (typeof GAME_RESULT_CHANGE_REASONS)[keyof typeof GAME_RESULT_CHANGE_REASONS];

/**
 * The score of a result as the history stores it (`GAME_CHANGE_FIELDS.RESULT`): home runs, a hyphen, away
 * runs (`5-3`). The innings and the coin toss are not part of it: a correction of only those keeps the
 * same text on both sides of the history item.
 */
export function gameScoreLabel(result: { readonly homeRuns: number; readonly awayRuns: number }): string {
  return `${String(result.homeRuns)}-${String(result.awayRuns)}`;
}

/**
 * One change of one field of a game. `from` and `to` are the previous and the new value: an ISO 8601
 * instant in UTC for `startsAt`, a `GameStatus` for `status`, the score (`gameScoreLabel`, `5-3`) for
 * `result`, an id for the others. All the items of one request share `at` and `reason`. Who made the
 * change is stored but never returned.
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
