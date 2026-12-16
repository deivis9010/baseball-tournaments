import {
  type CreateSeasonRequest,
  SEASON_LIMITS,
  SEASON_YEAR_LIMITS,
  type SeasonResponse,
  type UpdateSeasonRequest,
  yearOf,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../core/http/error-codes';
import { isValidationErrorDetails } from '../../core/http/is-validation-error-details';
import type { TranslateFunction } from '../../core/i18n/types';

/** Values of the season form, as typed (not trimmed yet). The year is the text of a number field. */
export interface SeasonFormValues {
  readonly year: string;
  readonly name: string;
}

/** What is wrong with each field, as the form shows it next to the field. */
export type YearProblem = 'required' | 'range';
export type SeasonNameProblem = 'maxLength';

export interface SeasonFormProblems {
  readonly year?: YearProblem;
  readonly name?: SeasonNameProblem;
}

/** The fields of the form, in the order they are shown (the first with a problem gets the focus). */
export const SEASON_FIELDS = ['year', 'name'] as const;

export type SeasonField = (typeof SEASON_FIELDS)[number];

/** A new season's values: the year of `today` (`YYYY-MM-DD`), the usual case, and no name. */
export function newSeasonFormValues(today: string): SeasonFormValues {
  return { year: String(yearOf(today)), name: '' };
}

/** The values of an existing season, to rename it. A missing name is an empty field. */
export function seasonFormValuesOf(season: SeasonResponse): SeasonFormValues {
  return { year: String(season.year), name: season.name ?? '' };
}

/** The year typed, or `undefined` when it is not a whole number of digits. */
function parseYear(value: string): number | undefined {
  const year = value.trim();
  return /^\d+$/.test(year) ? Number(year) : undefined;
}

/**
 * Checks the limits of the contracts before sending (`SEASON_YEAR_LIMITS`, `SEASON_LIMITS`), the name
 * trimmed and counted with `textLength`, as the API does. Only a convenience: the API checks everything
 * again. `checkYear: false` skips the year, which an existing season cannot change.
 */
export function checkSeasonForm(values: SeasonFormValues, checkYear = true): SeasonFormProblems {
  let yearProblem: YearProblem | undefined;
  if (checkYear) {
    const year = parseYear(values.year);
    if (values.year.trim() === '') {
      yearProblem = 'required';
    } else if (year === undefined || year < SEASON_YEAR_LIMITS.min || year > SEASON_YEAR_LIMITS.max) {
      yearProblem = 'range';
    }
  }
  return {
    ...(yearProblem === undefined ? {} : { year: yearProblem }),
    ...(textLength(values.name.trim()) > SEASON_LIMITS.name.maxLength ? { name: 'maxLength' as const } : {}),
  };
}

/** The first field with a problem, or `undefined` when the form is valid. */
export function firstSeasonProblemField(problems: SeasonFormProblems): SeasonField | undefined {
  return SEASON_FIELDS.find((field) => problems[field] !== undefined);
}

/** Body of the create request: the year as a number and the trimmed name, left out when empty. */
export function toCreateSeasonRequest(values: SeasonFormValues): CreateSeasonRequest {
  const name = values.name.trim();
  return { year: Number(values.year.trim()), ...(name === '' ? {} : { name }) };
}

/**
 * Body of the rename request: the trimmed name when it changed; a cleared name is sent as `''`, which
 * the API reads as "remove it". `undefined` when nothing changed.
 */
export function toUpdateSeasonRequest(
  season: SeasonResponse,
  values: SeasonFormValues,
): UpdateSeasonRequest | undefined {
  const name = values.name.trim();
  return name === (season.name ?? '') ? undefined : { name };
}

/** The problem of one field from the constraint names the API reports on it; none for an unknown one. */
function apiProblems(field: string, constraints: readonly string[]): SeasonFormProblems {
  switch (field) {
    case 'year':
      return constraints.some((constraint) => ['isInt', 'min', 'max'].includes(constraint)) ? { year: 'range' } : {};
    case 'name':
      return constraints.includes('maxLength') ? { name: 'maxLength' } : {};
    default:
      return {};
  }
}

/**
 * The problems the API reports on the form's fields (`400 VALIDATION_FAILED` with `details.fields`),
 * or `undefined` when the error is anything else or names no known field and rule; then the caller
 * shows it as a general error (for example `SEASON_YEAR_TAKEN`).
 */
export function seasonProblemsOf(error: unknown): SeasonFormProblems | undefined {
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  let problems: SeasonFormProblems = {};
  for (const { field, constraints } of error.details.fields) {
    // The first report of a field wins; the API sends each field once.
    problems = { ...apiProblems(field, constraints), ...problems };
  }
  return firstSeasonProblemField(problems) === undefined ? undefined : problems;
}

/** Text of a problem of the year, with the limits of the contracts. */
export function yearProblemText(problem: YearProblem, t: TranslateFunction): string {
  return problem === 'required'
    ? t('seasons.form.problems.yearRequired')
    : t('seasons.form.problems.yearRange', { min: SEASON_YEAR_LIMITS.min, max: SEASON_YEAR_LIMITS.max });
}

/** Text of a problem of the name, with the limit of the contracts. */
export function seasonNameProblemText(_problem: SeasonNameProblem, t: TranslateFunction): string {
  return t('seasons.form.problems.nameMaxLength', { max: SEASON_LIMITS.name.maxLength });
}
