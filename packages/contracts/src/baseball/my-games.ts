import { GAME_STATUSES, type GameSide, type GameStatus, type GameVenue } from './games.js';

/**
 * The statuses "my games" lists for the scorer assigned to a game: still to capture (`scheduled`), sent
 * back by the board (`returned`), waiting for the board's review (`submitted`) and, only when asked,
 * `published`. A postponed or cancelled game is not the scorer's work, so it is never listed.
 */
export const MY_GAME_STATUSES = [
  GAME_STATUSES.SCHEDULED,
  GAME_STATUSES.RETURNED,
  GAME_STATUSES.SUBMITTED,
  GAME_STATUSES.PUBLISHED,
] as const satisfies readonly GameStatus[];

export type MyGameStatus = (typeof MY_GAME_STATUSES)[number];

/** The statuses "my games" lists without a `status` filter: every game that still needs the scorer. */
export const MY_GAME_DEFAULT_STATUSES = [
  GAME_STATUSES.SCHEDULED,
  GAME_STATUSES.RETURNED,
  GAME_STATUSES.SUBMITTED,
] as const satisfies readonly MyGameStatus[];

/** The tournament of a game in "my games": the list spans every tournament of the league. */
export interface MyGameTournament {
  readonly id: string;
  readonly name: string;
}

/**
 * One game of "my games" (`GET /api/organizations/:organizationId/my-games`): only what the scorer needs
 * to find and capture it. No umpires, history or scorer: the caller is the scorer. `startsAt` is the
 * instant in UTC; `startDate` and `startTime` are the league's wall clock, as in `GameResponse`.
 * `revision` is the game's, for the capture to send back.
 */
export interface MyGameResponse {
  readonly id: string;
  readonly tournament: MyGameTournament;
  readonly status: MyGameStatus;
  readonly revision: number;
  readonly startsAt: string;
  readonly startDate: string;
  readonly startTime: string;
  readonly venue: GameVenue;
  readonly home: GameSide;
  readonly away: GameSide;
}

/** Filter of "my games", next to the pagination: absent `status` lists `MY_GAME_DEFAULT_STATUSES`. */
export interface ListMyGamesQuery {
  readonly status?: MyGameStatus;
}
