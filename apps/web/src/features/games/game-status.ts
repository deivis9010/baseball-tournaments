import {
  type ChangeGameStatusRequest,
  GAME_LIMITS,
  GAME_STATUS_TRANSITIONS,
  GAME_STATUSES,
  type GameResponse,
  type GameStatus,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

import { dateProblem, type GameDateRange, type GameFormProblems, timeProblem } from './game-form';

/**
 * The status changes the board starts from a game: postpone, reschedule (back to `scheduled`) or cancel.
 * Taken from the targets of `GAME_STATUS_TRANSITIONS`, so a result status (`submitted`, `returned`,
 * `published`) can never be offered here: the result flow has its own screens.
 */
export type GameStatusTarget = (typeof GAME_STATUS_TRANSITIONS)[GameStatus][number];

/**
 * The status changes `game` allows, in the order of its buttons, from `GAME_STATUS_TRANSITIONS` (the
 * same map the API applies): a scheduled game is postponed or cancelled, a postponed one rescheduled or
 * cancelled, and a cancelled one or one whose result is in review has none.
 */
export function statusTargetsOf(game: Pick<GameResponse, 'status'>): readonly GameStatusTarget[] {
  return GAME_STATUS_TRANSITIONS[game.status];
}

/** Values of the status change dialog, as typed. Only a reschedule shows the date, time and venue. */
export interface GameStatusValues {
  readonly reason: string;
  readonly startDate: string;
  readonly startTime: string;
  readonly venueId: string;
}

/** The dialog opens with an empty reason and, for a reschedule, an empty start and the game's venue. */
export function statusValuesOf(game: GameResponse): GameStatusValues {
  return { reason: '', startDate: '', startTime: '', venueId: game.venue.id };
}

/** The problems of the dialog, with the shapes of the game form so its texts are reused. */
export type GameStatusProblems = Pick<GameFormProblems, 'startDate' | 'startTime' | 'venueId' | 'reason'>;

/** The fields of the dialog in their order, so the first one with a problem receives the focus. */
export const GAME_STATUS_FIELDS = ['startDate', 'startTime', 'venueId', 'reason'] as const;

export type GameStatusField = (typeof GAME_STATUS_FIELDS)[number];

function isReschedule(target: GameStatusTarget): boolean {
  return target === GAME_STATUSES.SCHEDULED;
}

/**
 * Checks the dialog before sending, with the API's rules: a reason always (trimmed, at most
 * `GAME_LIMITS.reason.maxLength` characters) and, for a reschedule, a real date within the tournament,
 * a time `HH:mm` and a venue. Only a convenience: the API checks everything again.
 */
export function checkStatusChange(
  values: GameStatusValues,
  target: GameStatusTarget,
  range: GameDateRange,
): GameStatusProblems {
  const reason = values.reason.trim();
  const reasonProblem =
    reason === '' ? 'required' : textLength(reason) > GAME_LIMITS.reason.maxLength ? 'tooLong' : undefined;
  const startDate = isReschedule(target) ? dateProblem(values.startDate, range) : undefined;
  const startTime = isReschedule(target) ? timeProblem(values.startTime) : undefined;
  const venueId = isReschedule(target) && values.venueId === '' ? 'required' : undefined;
  return {
    ...(startDate === undefined ? {} : { startDate }),
    ...(startTime === undefined ? {} : { startTime }),
    ...(venueId === undefined ? {} : { venueId }),
    ...(reasonProblem === undefined ? {} : { reason: reasonProblem }),
  };
}

/** Whether the problems block the request. */
export function hasStatusProblems(problems: GameStatusProblems): boolean {
  return GAME_STATUS_FIELDS.some((field) => problems[field] !== undefined);
}

/**
 * Body of the status change of `game`: its revision, the target and the trimmed reason; a reschedule
 * adds the new start and, only when it changes, the venue (absent keeps the game's).
 */
export function toChangeGameStatusRequest(
  game: GameResponse,
  target: GameStatusTarget,
  values: GameStatusValues,
): ChangeGameStatusRequest {
  const base = { revision: game.revision, status: target, reason: values.reason.trim() };
  if (!isReschedule(target)) return base;
  return {
    ...base,
    startDate: values.startDate,
    startTime: values.startTime,
    ...(values.venueId === game.venue.id ? {} : { venueId: values.venueId }),
  };
}
