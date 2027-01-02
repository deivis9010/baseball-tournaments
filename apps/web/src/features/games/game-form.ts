import {
  BASEBALL_ERROR_CODES,
  type CreateGameRequest,
  GAME_LIMITS,
  type GameConflictDetails,
  type GameResponse,
  isCalendarDate,
  type ScorerResponse,
  TIME_OF_DAY_PATTERN,
  type TournamentResponse,
  type UpdateGameRequest,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../core/http/error-codes';
import { isValidationErrorDetails } from '../../core/http/is-validation-error-details';
import { formatCalendarDate } from '../../core/dates/calendar-date';
import type { Locale, TranslateFunction } from '../../core/i18n/types';

/**
 * Values of the game form, as typed: ids from the selects, `YYYY-MM-DD` and `HH:mm` from the inputs, the
 * chosen umpires in the order they were chosen (no position: umpires rotate), the scorer's account id
 * (empty for none) and the reason of an edit (the new game form has no reason field and leaves it empty).
 */
export interface GameFormValues {
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  readonly startDate: string;
  readonly startTime: string;
  readonly venueId: string;
  readonly umpireIds: readonly string[];
  readonly scorerId: string;
  readonly reason: string;
}

export const EMPTY_GAME_FORM: GameFormValues = {
  homeEntryId: '',
  awayEntryId: '',
  startDate: '',
  startTime: '',
  venueId: '',
  umpireIds: [],
  scorerId: '',
  reason: '',
};

/**
 * The umpire list after checking (`checked: true`) or unchecking one: a checked umpire is added at the
 * end once, never twice, and never beyond `GAME_LIMITS.umpires.maxItems`; an unchecked one is removed.
 */
export function toggleUmpire(umpireIds: readonly string[], umpireId: string, checked: boolean): readonly string[] {
  if (!checked) return umpireIds.filter((id) => id !== umpireId);
  if (umpireIds.includes(umpireId) || umpireIds.length >= GAME_LIMITS.umpires.maxItems) return umpireIds;
  return [...umpireIds, umpireId];
}

/**
 * Whether the umpires of the values differ from the game's. Compared as sets: umpires have no position,
 * so the same umpires in another order are no change (as for the API).
 */
export function gameUmpiresChanged(game: GameResponse, values: GameFormValues): boolean {
  const stored = new Set(game.umpires.map(({ id }) => id));
  return values.umpireIds.length !== stored.size || values.umpireIds.some((id) => !stored.has(id));
}

/** A scorer a select offers; `stale` for the game's scorer that is no longer an active scorer. */
export interface ScorerOption extends ScorerResponse {
  readonly stale: boolean;
}

/** The active scorers, then the game's scorer when it is no longer among them. */
export function scorerOptionsOf(active: readonly ScorerResponse[], game: GameResponse | undefined): ScorerOption[] {
  const options = active.map((scorer) => ({ ...scorer, stale: false }));
  const kept = game?.scorer;
  return kept === undefined || active.some(({ userId }) => userId === kept.userId)
    ? options
    : [...options, { ...kept, stale: true }];
}

/** Whether the scorer of the values differs from the game's (none on both sides is no change). */
export function gameScorerChanged(game: GameResponse, values: GameFormValues): boolean {
  return values.scorerId !== (game.scorer?.userId ?? '');
}

/** The edit form of `game`, prefilled with its values and an empty reason. */
export function gameFormValuesOf(game: GameResponse): GameFormValues {
  return {
    homeEntryId: game.home.entryId,
    awayEntryId: game.away.entryId,
    startDate: game.startDate,
    startTime: game.startTime,
    venueId: game.venue.id,
    umpireIds: game.umpires.map(({ id }) => id),
    scorerId: game.scorer?.userId ?? '',
    reason: '',
  };
}

/** Whether the start (date or time) differs from the game's. */
function startChanged(game: GameResponse, values: GameFormValues): boolean {
  return values.startDate !== game.startDate || values.startTime !== game.startTime;
}

/**
 * Whether the values change a field whose change needs a reason: the start, the venue or a team (not
 * the umpires or the scorer). The API decides the same on its side (and is the authority).
 */
export function gameScheduleChanged(game: GameResponse, values: GameFormValues): boolean {
  return (
    startChanged(game, values) ||
    values.venueId !== game.venue.id ||
    values.homeEntryId !== game.home.entryId ||
    values.awayEntryId !== game.away.entryId
  );
}

/**
 * The fields that can have a problem: the umpire picker cannot (it never allows a repeat or a fifth one),
 * nor the optional scorer select (it only offers the league's scorers, or none).
 */
export type GameFormField = Exclude<keyof GameFormValues, 'umpireIds' | 'scorerId'>;

/** What is wrong with each field, as the form shows it next to the field. */
export interface GameFormProblems {
  readonly homeEntryId?: 'required';
  readonly awayEntryId?: 'required' | 'teamsSame';
  readonly startDate?: 'required' | 'invalid' | 'outside';
  readonly startTime?: 'required' | 'invalid';
  readonly venueId?: 'required';
  readonly reason?: 'required' | 'tooLong';
}

/** The fields in the order of the form, so the first one with a problem receives the focus. */
export const GAME_FORM_FIELDS: readonly GameFormField[] = [
  'homeEntryId',
  'awayEntryId',
  'startDate',
  'startTime',
  'venueId',
  'reason',
];

/** The tournament dates the form checks the game date against. */
export type GameDateRange = Pick<TournamentResponse, 'startsOn' | 'endsOn'>;

/** What is wrong with a league date of the form: empty, not a real date, or outside the tournament. */
export function dateProblem(startDate: string, range: GameDateRange): GameFormProblems['startDate'] {
  if (startDate === '') return 'required';
  if (!isCalendarDate(startDate)) return 'invalid';
  // Zero-padded YYYY-MM-DD strings sort as dates.
  return startDate < range.startsOn || startDate > range.endsOn ? 'outside' : undefined;
}

/** What is wrong with a time of the form: empty or not `HH:mm`. */
export function timeProblem(startTime: string): GameFormProblems['startTime'] {
  if (startTime === '') return 'required';
  return TIME_OF_DAY_PATTERN.test(startTime) ? undefined : 'invalid';
}

/** An edit needs a reason when it changes the start, the venue or a team; it never exceeds the limit. */
function reasonProblem(values: GameFormValues, original: GameResponse): GameFormProblems['reason'] {
  const reason = values.reason.trim();
  if (textLength(reason) > GAME_LIMITS.reason.maxLength) return 'tooLong';
  return reason === '' && gameScheduleChanged(original, values) ? 'required' : undefined;
}

/**
 * Checks the form before sending, with the same rules as the API (two different entries, a real date
 * within the tournament, a time `HH:mm`, and for an edit of `original` a reason when the start, the
 * venue or a team changes). Only a convenience: the API checks everything again.
 */
export function checkGameForm(values: GameFormValues, range: GameDateRange, original?: GameResponse): GameFormProblems {
  const awayEntryId =
    values.awayEntryId === '' ? 'required' : values.awayEntryId === values.homeEntryId ? 'teamsSame' : undefined;
  const problems: GameFormProblems = {
    homeEntryId: values.homeEntryId === '' ? 'required' : undefined,
    awayEntryId,
    startDate: dateProblem(values.startDate, range),
    startTime: timeProblem(values.startTime),
    venueId: values.venueId === '' ? 'required' : undefined,
    reason: original === undefined ? undefined : reasonProblem(values, original),
  };
  return Object.fromEntries(Object.entries(problems).filter(([, problem]) => problem !== undefined));
}

/** Whether the problems block the request. */
export function hasGameProblems(problems: GameFormProblems): boolean {
  return GAME_FORM_FIELDS.some((field) => problems[field] !== undefined);
}

/**
 * Body of the create request: the values as they are (the selects and inputs give the API's formats),
 * the umpires only when some were chosen and the scorer only when one was chosen.
 */
export function toCreateGameRequest(values: GameFormValues): CreateGameRequest {
  return {
    homeEntryId: values.homeEntryId,
    awayEntryId: values.awayEntryId,
    startDate: values.startDate,
    startTime: values.startTime,
    venueId: values.venueId,
    ...(values.umpireIds.length === 0 ? {} : { umpireIds: values.umpireIds }),
    ...(values.scorerId === '' ? {} : { scorerId: values.scorerId }),
  };
}

/**
 * Body of the edit request of `game`: its revision, only the fields that change (the date and the time
 * together when either changes, as the API requires; the whole umpire list when the umpires change; the
 * scorer when it changes, `null` to remove it) and, when the schedule changes, the trimmed reason. `undefined` when nothing changes: there is nothing to
 * send.
 */
export function toUpdateGameRequest(game: GameResponse, values: GameFormValues): UpdateGameRequest | undefined {
  const scheduleChanged = gameScheduleChanged(game, values);
  const umpiresChanged = gameUmpiresChanged(game, values);
  const scorerChanged = gameScorerChanged(game, values);
  if (!scheduleChanged && !umpiresChanged && !scorerChanged) return undefined;
  return {
    revision: game.revision,
    ...(startChanged(game, values) ? { startDate: values.startDate, startTime: values.startTime } : {}),
    ...(values.venueId === game.venue.id ? {} : { venueId: values.venueId }),
    ...(values.homeEntryId === game.home.entryId ? {} : { homeEntryId: values.homeEntryId }),
    ...(values.awayEntryId === game.away.entryId ? {} : { awayEntryId: values.awayEntryId }),
    ...(umpiresChanged ? { umpireIds: values.umpireIds } : {}),
    ...(scorerChanged ? { scorerId: values.scorerId === '' ? null : values.scorerId } : {}),
    ...(scheduleChanged ? { reason: values.reason.trim() } : {}),
  };
}

function problemOfField(field: GameFormField): GameFormProblems {
  switch (field) {
    case 'homeEntryId':
      return { homeEntryId: 'required' };
    case 'awayEntryId':
      return { awayEntryId: 'required' };
    case 'startDate':
      return { startDate: 'invalid' };
    case 'startTime':
      return { startTime: 'invalid' };
    case 'venueId':
      return { venueId: 'required' };
    case 'reason':
      return { reason: 'tooLong' };
  }
}

function isGameFormField(field: string): field is GameFormField {
  return (GAME_FORM_FIELDS as readonly string[]).includes(field);
}

/**
 * The problems the API reports on the fields (`400 VALIDATION_FAILED` with `details.fields`, or `400
 * GAME_REASON_REQUIRED` on the reason), or `undefined` when the error is anything else or names no field
 * of the form; then the caller shows it as a general error (for example `GAME_DATE_OUTSIDE_TOURNAMENT`
 * or `VENUE_INACTIVE`).
 */
export function gameProblemsOf(error: unknown): GameFormProblems | undefined {
  if (error instanceof ApiError && error.code === BASEBALL_ERROR_CODES.GAME_REASON_REQUIRED) {
    return { reason: 'required' };
  }
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  const problems = error.details.fields
    .map(({ field }) => field)
    .filter(isGameFormField)
    .reduce<GameFormProblems>((all, field) => ({ ...all, ...problemOfField(field) }), {});
  return hasGameProblems(problems) ? problems : undefined;
}

/** Text of the problem of one field, with the tournament dates; `undefined` without a problem. */
export function gameProblemText(
  problems: GameFormProblems,
  field: GameFormField,
  range: GameDateRange,
  t: TranslateFunction,
  locale: Locale,
): string | undefined {
  switch (field) {
    case 'homeEntryId':
      return problems.homeEntryId === undefined ? undefined : t('games.form.problems.homeRequired');
    case 'awayEntryId':
      if (problems.awayEntryId === undefined) return undefined;
      return problems.awayEntryId === 'teamsSame'
        ? t('games.form.problems.teamsSame')
        : t('games.form.problems.awayRequired');
    case 'startDate':
      switch (problems.startDate) {
        case undefined:
          return undefined;
        case 'required':
          return t('games.form.problems.dateRequired');
        case 'invalid':
          return t('games.form.problems.dateInvalid');
        case 'outside':
          return t('games.form.problems.dateOutside', {
            startsOn: formatCalendarDate(range.startsOn, locale),
            endsOn: formatCalendarDate(range.endsOn, locale),
          });
      }
      return undefined;
    case 'startTime':
      if (problems.startTime === undefined) return undefined;
      return problems.startTime === 'required'
        ? t('games.form.problems.timeRequired')
        : t('games.form.problems.timeInvalid');
    case 'venueId':
      return problems.venueId === undefined ? undefined : t('games.form.problems.venueRequired');
    case 'reason':
      if (problems.reason === undefined) return undefined;
      return problems.reason === 'required'
        ? t('games.form.problems.reasonRequired')
        : t('games.form.problems.reasonTooLong', { max: GAME_LIMITS.reason.maxLength });
  }
}

/** An id as the API writes it (a lowercase ObjectId): only such a value goes into a link. */
const OBJECT_ID = /^[0-9a-f]{24}$/;

/** The codes of a double booking, whose `details` may name the clashing game. */
const BUSY_CODES: readonly string[] = [
  BASEBALL_ERROR_CODES.GAME_TEAM_BUSY,
  BASEBALL_ERROR_CODES.GAME_VENUE_BUSY,
  BASEBALL_ERROR_CODES.GAME_UMPIRE_BUSY,
];

function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && OBJECT_ID.test(value);
}

/**
 * The clashing game of a `409 GAME_TEAM_BUSY`, `GAME_VENUE_BUSY` or `GAME_UMPIRE_BUSY`, or `undefined` for any other
 * error, for one without `details` (the API's last barrier sends none) or with ids that are not
 * ObjectIds. The details arrive as `unknown` data, so each id is checked before it goes into a link.
 */
export function gameConflictOf(error: unknown): GameConflictDetails | undefined {
  if (!(error instanceof ApiError) || !BUSY_CODES.includes(error.code)) return undefined;
  const gameId: unknown = error.details?.gameId;
  const tournamentId: unknown = error.details?.tournamentId;
  return isObjectId(gameId) && isObjectId(tournamentId) ? { gameId, tournamentId } : undefined;
}

/** The anchor of a game in the list of its tournament, `game-<id>`. */
export function gameAnchorId(gameId: string): string {
  return `game-${gameId}`;
}
