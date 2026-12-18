import {
  GAME_TIEBREAK_METHODS,
  type GameTiebreak,
  type GameTiebreakMethod,
  SETTINGS_CHANGE_REASON_MAX_LENGTH,
  SETTINGS_LIMITS,
  type TournamentSettings,
  type TournamentSettingsChanges,
  type UpdateTournamentSettingsRequest,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../core/http/error-codes';
import { isValidationErrorDetails } from '../../core/http/is-validation-error-details';
import type { TranslateFunction } from '../../core/i18n/types';

/**
 * Values of the settings form, as typed. Numbers are the text of number fields (`''` when empty: for
 * `rainMinInnings`, `innings` and `maxExtraInnings` it means "not set"); the time is `HH:mm`.
 */
export interface SettingsFormValues {
  readonly minAppearances: string;
  readonly oneCategoryPerSeason: boolean;
  readonly transfersPerPlayer: string;
  readonly rosterDeadlineDays: string;
  readonly rosterDeadlineTime: string;
  readonly innings: string;
  readonly rainMinInnings: string;
  readonly tiebreakMethod: GameTiebreakMethod;
  readonly maxExtraInnings: string;
  readonly forfeitRuns: string;
  readonly forfeitCredit: boolean;
  /** In order of use, as typed (trimmed when sent). */
  readonly standingsTiebreakers: readonly string[];
  readonly reason: string;
}

/** The fields that can have a problem, in the order they are shown (the first one gets the focus). */
export const SETTINGS_FIELDS = [
  'minAppearances',
  'transfersPerPlayer',
  'rosterDeadlineDays',
  'rosterDeadlineTime',
  'innings',
  'rainMinInnings',
  'maxExtraInnings',
  'forfeitRuns',
  'standingsTiebreakers',
  'reason',
] as const;

export type SettingsField = (typeof SETTINGS_FIELDS)[number];

/** The number fields, each with its range in `SETTINGS_LIMITS`. */
export type NumberField = Exclude<SettingsField, 'rosterDeadlineTime' | 'standingsTiebreakers' | 'reason'>;

/** Inclusive range of each number field, straight from `SETTINGS_LIMITS`. */
export const NUMBER_FIELD_LIMITS: Readonly<Record<NumberField, { readonly min: number; readonly max: number }>> = {
  minAppearances: SETTINGS_LIMITS.minAppearances,
  transfersPerPlayer: SETTINGS_LIMITS.transfersPerPlayer,
  rosterDeadlineDays: SETTINGS_LIMITS.rosterDeadlineDays,
  innings: SETTINGS_LIMITS.innings,
  rainMinInnings: SETTINGS_LIMITS.rainMinInnings,
  maxExtraInnings: SETTINGS_LIMITS.maxExtraInnings,
  forfeitRuns: SETTINGS_LIMITS.forfeitRuns,
};

/** Number fields that may stay empty: the setting is not decided yet (or, for extra innings, has no cap). */
const OPTIONAL_NUMBER_FIELDS: readonly NumberField[] = ['innings', 'rainMinInnings', 'maxExtraInnings'];

export type NumberProblem = 'required' | 'range';
export type TimeProblem = 'required' | 'invalid';
export type TiebreakersProblem = 'itemRequired' | 'itemMaxLength' | 'maxItems';
export type ReasonProblem = 'required' | 'maxLength';

export type SettingsFormProblems = Readonly<Partial<Record<NumberField, NumberProblem>>> & {
  readonly rosterDeadlineTime?: TimeProblem;
  readonly standingsTiebreakers?: TiebreakersProblem;
  readonly reason?: ReasonProblem;
};

/** Whether a game tie-break method plays extra innings, so a cap (`maxExtraInnings`) applies to it. */
export function usesExtraInnings(method: GameTiebreakMethod): boolean {
  return method !== GAME_TIEBREAK_METHODS.COIN_TOSS;
}

function optionalNumberText(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

/** The form values of the current settings, with an empty reason. */
export function settingsFormValuesOf(settings: TournamentSettings): SettingsFormValues {
  return {
    minAppearances: String(settings.minAppearances),
    oneCategoryPerSeason: settings.oneCategoryPerSeason,
    transfersPerPlayer: String(settings.transfersPerPlayer),
    rosterDeadlineDays: String(settings.rosterDeadline.days),
    rosterDeadlineTime: settings.rosterDeadline.time,
    innings: optionalNumberText(settings.innings),
    rainMinInnings: optionalNumberText(settings.rainMinInnings),
    tiebreakMethod: settings.gameTiebreak.method,
    maxExtraInnings: optionalNumberText(settings.gameTiebreak.maxExtraInnings),
    forfeitRuns: String(settings.forfeitRuns),
    forfeitCredit: settings.forfeitCredit,
    standingsTiebreakers: [...settings.standingsTiebreakers],
    reason: '',
  };
}

/** The whole number typed, or `undefined` when it is not only digits. */
function parseWholeNumber(value: string): number | undefined {
  const text = value.trim();
  return /^\d+$/.test(text) ? Number(text) : undefined;
}

function numberProblemOf(field: NumberField, value: string): NumberProblem | undefined {
  if (value.trim() === '') {
    return OPTIONAL_NUMBER_FIELDS.includes(field) ? undefined : 'required';
  }
  const number = parseWholeNumber(value);
  const { min, max } = NUMBER_FIELD_LIMITS[field];
  return number === undefined || number < min || number > max ? 'range' : undefined;
}

function tiebreakersProblemOf(items: readonly string[]): TiebreakersProblem | undefined {
  const { maxItems, maxLength } = SETTINGS_LIMITS.standingsTiebreakers;
  if (items.some((item) => item.trim() === '')) {
    return 'itemRequired';
  }
  if (items.some((item) => textLength(item.trim()) > maxLength)) {
    return 'itemMaxLength';
  }
  return items.length > maxItems ? 'maxItems' : undefined;
}

/**
 * The problems of the settings, without the reason: the ranges of `SETTINGS_LIMITS` (the cap of extra
 * innings only when the chosen method plays them), the `HH:mm` time and the tie-breakers list. Only a
 * convenience: the API checks everything again.
 */
export function checkSettingsValues(values: SettingsFormValues): SettingsFormProblems {
  const numberFields: NumberField[] = [
    'minAppearances',
    'transfersPerPlayer',
    'rosterDeadlineDays',
    'innings',
    'rainMinInnings',
    'forfeitRuns',
    ...(usesExtraInnings(values.tiebreakMethod) ? (['maxExtraInnings'] as const) : []),
  ];
  let problems: SettingsFormProblems = {};
  for (const field of numberFields) {
    const problem = numberProblemOf(field, values[field]);
    if (problem !== undefined) {
      problems = { ...problems, [field]: problem };
    }
  }
  const time: TimeProblem | undefined =
    values.rosterDeadlineTime === ''
      ? 'required'
      : SETTINGS_LIMITS.rosterDeadlineTime.test(values.rosterDeadlineTime)
        ? undefined
        : 'invalid';
  const tiebreakers = tiebreakersProblemOf(values.standingsTiebreakers);
  return {
    ...problems,
    ...(time === undefined ? {} : { rosterDeadlineTime: time }),
    ...(tiebreakers === undefined ? {} : { standingsTiebreakers: tiebreakers }),
  };
}

/** The problem of the reason: required once trimmed, at most `SETTINGS_CHANGE_REASON_MAX_LENGTH` characters. */
export function reasonProblemOf(reason: string): ReasonProblem | undefined {
  const text = reason.trim();
  if (text === '') {
    return 'required';
  }
  return textLength(text) > SETTINGS_CHANGE_REASON_MAX_LENGTH ? 'maxLength' : undefined;
}

/** The first field with a problem, or `undefined` when there is none. */
export function firstSettingsProblemField(problems: SettingsFormProblems): SettingsField | undefined {
  return SETTINGS_FIELDS.find((field) => problems[field] !== undefined);
}

/** A number of checked values: `undefined` for an empty optional field. */
function numberOf(value: string): number | undefined {
  return value.trim() === '' ? undefined : Number(value.trim());
}

/** A game tie-break with the cap only when the method plays extra innings and one is set. */
function normalTiebreak(method: GameTiebreakMethod, maxExtraInnings: number | undefined): GameTiebreak {
  return usesExtraInnings(method) && maxExtraInnings !== undefined ? { method, maxExtraInnings } : { method };
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

/**
 * The settings that change, compared with `current`: each one whole (`rosterDeadline` and `gameTiebreak`
 * as complete objects when any part changed); an optional setting left empty is `null` only when it was
 * set. `undefined` when nothing changes. The values must have passed `checkSettingsValues`.
 */
export function settingsChangesOf(
  current: TournamentSettings,
  values: SettingsFormValues,
): TournamentSettingsChanges | undefined {
  const minAppearances = Number(values.minAppearances.trim());
  const transfersPerPlayer = Number(values.transfersPerPlayer.trim());
  const forfeitRuns = Number(values.forfeitRuns.trim());
  const rosterDeadline = { days: Number(values.rosterDeadlineDays.trim()), time: values.rosterDeadlineTime };
  const innings = numberOf(values.innings);
  const rainMinInnings = numberOf(values.rainMinInnings);
  const gameTiebreak = normalTiebreak(values.tiebreakMethod, numberOf(values.maxExtraInnings));
  const currentTiebreak = normalTiebreak(current.gameTiebreak.method, current.gameTiebreak.maxExtraInnings);
  const standingsTiebreakers = values.standingsTiebreakers.map((item) => item.trim());

  const changes: TournamentSettingsChanges = {
    ...(minAppearances === current.minAppearances ? {} : { minAppearances }),
    ...(values.oneCategoryPerSeason === current.oneCategoryPerSeason
      ? {}
      : { oneCategoryPerSeason: values.oneCategoryPerSeason }),
    ...(rosterDeadline.days === current.rosterDeadline.days && rosterDeadline.time === current.rosterDeadline.time
      ? {}
      : { rosterDeadline }),
    ...(transfersPerPlayer === current.transfersPerPlayer ? {} : { transfersPerPlayer }),
    ...(forfeitRuns === current.forfeitRuns ? {} : { forfeitRuns }),
    ...(values.forfeitCredit === current.forfeitCredit ? {} : { forfeitCredit: values.forfeitCredit }),
    ...(rainMinInnings === current.rainMinInnings ? {} : { rainMinInnings: rainMinInnings ?? null }),
    ...(innings === current.innings ? {} : { innings: innings ?? null }),
    ...(gameTiebreak.method === currentTiebreak.method &&
    gameTiebreak.maxExtraInnings === currentTiebreak.maxExtraInnings
      ? {}
      : { gameTiebreak }),
    ...(sameList(standingsTiebreakers, current.standingsTiebreakers) ? {} : { standingsTiebreakers }),
  };
  return Object.keys(changes).length === 0 ? undefined : changes;
}

/** Body of the change request: the changed settings and the trimmed reason; `undefined` when nothing changes. */
export function toUpdateSettingsRequest(
  current: TournamentSettings,
  values: SettingsFormValues,
): UpdateTournamentSettingsRequest | undefined {
  const changes = settingsChangesOf(current, values);
  return changes === undefined ? undefined : { changes, reason: values.reason.trim() };
}

const NUMBER_API_FIELDS: Readonly<Record<string, NumberField>> = {
  'changes.minAppearances': 'minAppearances',
  'changes.transfersPerPlayer': 'transfersPerPlayer',
  'changes.rosterDeadline.days': 'rosterDeadlineDays',
  'changes.innings': 'innings',
  'changes.rainMinInnings': 'rainMinInnings',
  'changes.gameTiebreak.maxExtraInnings': 'maxExtraInnings',
  'changes.forfeitRuns': 'forfeitRuns',
};

const NUMBER_CONSTRAINTS: readonly string[] = ['isInt', 'min', 'max'];

/** The problem of one field from the class-validator constraint names the API reports on it. */
function apiProblems(field: string, constraints: readonly string[]): SettingsFormProblems {
  const numberField = NUMBER_API_FIELDS[field];
  if (numberField !== undefined) {
    return constraints.some((constraint) => NUMBER_CONSTRAINTS.includes(constraint)) ? { [numberField]: 'range' } : {};
  }
  switch (field) {
    case 'changes.rosterDeadline.time':
      return constraints.includes('matches') || constraints.includes('isString')
        ? { rosterDeadlineTime: 'invalid' }
        : {};
    case 'changes.standingsTiebreakers':
      if (constraints.includes('arrayMaxSize')) {
        return { standingsTiebreakers: 'maxItems' };
      }
      if (constraints.includes('isNotEmpty')) {
        return { standingsTiebreakers: 'itemRequired' };
      }
      return constraints.includes('maxLength') ? { standingsTiebreakers: 'itemMaxLength' } : {};
    case 'reason':
      if (constraints.includes('isNotEmpty') || constraints.includes('isString')) {
        return { reason: 'required' };
      }
      return constraints.includes('maxLength') ? { reason: 'maxLength' } : {};
    default:
      return {};
  }
}

/**
 * The problems the API reports on the form's fields (`400 VALIDATION_FAILED` with `details.fields`, for
 * example `changes.forfeitRuns`), or `undefined` when the error is anything else or names no known
 * field and rule; then the caller shows it as a general error (for example `TOURNAMENT_CLOSED`).
 */
export function settingsProblemsOf(error: unknown): SettingsFormProblems | undefined {
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  let problems: SettingsFormProblems = {};
  for (const { field, constraints } of error.details.fields) {
    // The first report of a field wins.
    problems = { ...apiProblems(field, constraints), ...problems };
  }
  return firstSettingsProblemField(problems) === undefined ? undefined : problems;
}

/** Text of the problem of `field`, with the limits of the contracts. */
export function settingsProblemText(
  field: SettingsField,
  problems: SettingsFormProblems,
  t: TranslateFunction,
): string | undefined {
  switch (field) {
    case 'rosterDeadlineTime':
      if (problems.rosterDeadlineTime === undefined) {
        return undefined;
      }
      return problems.rosterDeadlineTime === 'required'
        ? t('tournaments.settings.problems.timeRequired')
        : t('tournaments.settings.problems.timeInvalid');
    case 'standingsTiebreakers':
      return tiebreakersProblemText(problems.standingsTiebreakers, t);
    case 'reason':
      if (problems.reason === undefined) {
        return undefined;
      }
      return problems.reason === 'required'
        ? t('tournaments.settings.problems.reasonRequired')
        : t('tournaments.settings.problems.reasonMaxLength', { max: SETTINGS_CHANGE_REASON_MAX_LENGTH });
    default: {
      const problem = problems[field];
      if (problem === undefined) {
        return undefined;
      }
      return problem === 'required'
        ? t('tournaments.settings.problems.numberRequired', NUMBER_FIELD_LIMITS[field])
        : t('tournaments.settings.problems.numberRange', NUMBER_FIELD_LIMITS[field]);
    }
  }
}

function tiebreakersProblemText(problem: TiebreakersProblem | undefined, t: TranslateFunction): string | undefined {
  const { maxItems, maxLength } = SETTINGS_LIMITS.standingsTiebreakers;
  switch (problem) {
    case undefined:
      return undefined;
    case 'itemRequired':
      return t('tournaments.settings.problems.criterionRequired');
    case 'itemMaxLength':
      return t('tournaments.settings.problems.criterionMaxLength', { max: maxLength });
    case 'maxItems':
      return t('tournaments.settings.problems.criteriaMaxItems', { max: maxItems });
  }
}
