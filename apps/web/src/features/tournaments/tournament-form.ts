import {
  type CreateTournamentRequest,
  isCalendarDate,
  SLUG_PATTERN,
  TOURNAMENT_ERROR_CODES,
  TOURNAMENT_LIMITS,
  tournamentDateBounds,
  type TournamentResponse,
  type UpdateTournamentRequest,
  validateTournamentDates,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../core/http/error-codes';
import { isValidationErrorDetails } from '../../core/http/is-validation-error-details';
import type { TranslateFunction } from '../../core/i18n/types';

/** Values of the tournament form, as typed (not trimmed yet). Dates are `YYYY-MM-DD` from date fields. */
export interface TournamentFormValues {
  readonly seasonId: string;
  readonly categoryId: string;
  readonly name: string;
  readonly slug: string;
  readonly startsOn: string;
  readonly endsOn: string;
}

/** What is wrong with each field, as the form shows it next to the field. */
export type ChoiceProblem = 'required';
export type TournamentNameProblem = 'required' | 'maxLength';
export type TournamentSlugProblem = 'required' | 'pattern';
export type StartsOnProblem = 'required' | 'invalid' | 'outsideSeasonYear';
export type EndsOnProblem = 'required' | 'invalid' | 'beforeStart' | 'tooLate';

export interface TournamentFormProblems {
  readonly seasonId?: ChoiceProblem;
  readonly categoryId?: ChoiceProblem;
  readonly name?: TournamentNameProblem;
  readonly slug?: TournamentSlugProblem;
  readonly startsOn?: StartsOnProblem;
  readonly endsOn?: EndsOnProblem;
}

/** The fields of the form, in the order they are shown (the first with a problem gets the focus). */
export const TOURNAMENT_FIELDS = ['seasonId', 'categoryId', 'name', 'slug', 'startsOn', 'endsOn'] as const;

export type TournamentField = (typeof TOURNAMENT_FIELDS)[number];

/** A new tournament's values in `seasonId` (may be `''`): everything else empty. */
export function newTournamentFormValues(seasonId: string): TournamentFormValues {
  return { seasonId, categoryId: '', name: '', slug: '', startsOn: '', endsOn: '' };
}

/** The values of an existing tournament, to edit them. */
export function tournamentFormValuesOf(tournament: TournamentResponse): TournamentFormValues {
  const { seasonId, categoryId, name, slug, startsOn, endsOn } = tournament;
  return { seasonId, categoryId, name, slug, startsOn, endsOn };
}

function nameProblemOf(value: string): TournamentNameProblem | undefined {
  const name = value.trim();
  if (textLength(name) < TOURNAMENT_LIMITS.name.minLength) {
    return 'required';
  }
  return textLength(name) > TOURNAMENT_LIMITS.name.maxLength ? 'maxLength' : undefined;
}

function slugProblemOf(value: string): TournamentSlugProblem | undefined {
  const slug = value.trim();
  if (slug === '') {
    return 'required';
  }
  return SLUG_PATTERN.test(slug) ? undefined : 'pattern';
}

/**
 * The problems of the two dates. Each must be a calendar date and the end not before the start; with
 * the season's year known, `validateTournamentDates` (the API's own rule) decides the rest.
 */
function dateProblemsOf(
  startsOn: string,
  endsOn: string,
  seasonYear: number | undefined,
): Pick<TournamentFormProblems, 'startsOn' | 'endsOn'> {
  const start: StartsOnProblem | undefined =
    startsOn === '' ? 'required' : isCalendarDate(startsOn) ? undefined : 'invalid';
  const end: EndsOnProblem | undefined = endsOn === '' ? 'required' : isCalendarDate(endsOn) ? undefined : 'invalid';
  if (start !== undefined || end !== undefined) {
    return { ...(start === undefined ? {} : { startsOn: start }), ...(end === undefined ? {} : { endsOn: end }) };
  }
  if (seasonYear === undefined) {
    // Zero-padded calendar dates sort as dates.
    return endsOn < startsOn ? { endsOn: 'beforeStart' } : {};
  }
  switch (validateTournamentDates(seasonYear, startsOn, endsOn)) {
    case TOURNAMENT_ERROR_CODES.TOURNAMENT_DATES_INVALID:
      return { endsOn: 'beforeStart' };
    case TOURNAMENT_ERROR_CODES.TOURNAMENT_START_OUTSIDE_SEASON_YEAR:
      return { startsOn: 'outsideSeasonYear' };
    case TOURNAMENT_ERROR_CODES.TOURNAMENT_END_TOO_LATE:
      return { endsOn: 'tooLate' };
    case null:
      return {};
  }
}

/**
 * Checks the rules of the contracts before sending: a season and a category chosen, `TOURNAMENT_LIMITS`
 * on the trimmed name counted with `textLength`, `SLUG_PATTERN`, and the dates against the year of the
 * season (`seasonYear`, `undefined` when unknown) with `validateTournamentDates`, as the API does. Only
 * a convenience: the API checks everything again.
 */
export function checkTournamentForm(
  values: TournamentFormValues,
  seasonYear: number | undefined,
): TournamentFormProblems {
  const name = nameProblemOf(values.name);
  const slug = slugProblemOf(values.slug);
  return {
    ...(values.seasonId === '' ? { seasonId: 'required' as const } : {}),
    ...(values.categoryId === '' ? { categoryId: 'required' as const } : {}),
    ...(name === undefined ? {} : { name }),
    ...(slug === undefined ? {} : { slug }),
    ...dateProblemsOf(values.startsOn, values.endsOn, seasonYear),
  };
}

/** The first field with a problem, or `undefined` when the form is valid. */
export function firstTournamentProblemField(problems: TournamentFormProblems): TournamentField | undefined {
  return TOURNAMENT_FIELDS.find((field) => problems[field] !== undefined);
}

/** Body of the create request, name and slug trimmed. */
export function toCreateTournamentRequest(values: TournamentFormValues): CreateTournamentRequest {
  return {
    seasonId: values.seasonId,
    categoryId: values.categoryId,
    name: values.name.trim(),
    slug: values.slug.trim(),
    startsOn: values.startsOn,
    endsOn: values.endsOn,
  };
}

/**
 * Body of the update request: only the fields that changed, trimmed; never the season, which does not
 * change. `undefined` when nothing changed.
 */
export function toUpdateTournamentRequest(
  tournament: TournamentResponse,
  values: TournamentFormValues,
): UpdateTournamentRequest | undefined {
  const name = values.name.trim();
  const slug = values.slug.trim();
  const body: UpdateTournamentRequest = {
    ...(name === tournament.name ? {} : { name }),
    ...(slug === tournament.slug ? {} : { slug }),
    ...(values.categoryId === tournament.categoryId ? {} : { categoryId: values.categoryId }),
    ...(values.startsOn === tournament.startsOn ? {} : { startsOn: values.startsOn }),
    ...(values.endsOn === tournament.endsOn ? {} : { endsOn: values.endsOn }),
  };
  return Object.keys(body).length === 0 ? undefined : body;
}

/**
 * The problem of one field from the class-validator constraint names the API reports on it; none for
 * a field or rule the form does not know.
 */
function apiProblems(field: string, constraints: readonly string[]): TournamentFormProblems {
  switch (field) {
    case 'seasonId':
      return constraints.includes('isMongoId') ? { seasonId: 'required' } : {};
    case 'categoryId':
      return constraints.includes('isMongoId') ? { categoryId: 'required' } : {};
    case 'name':
      if (constraints.includes('isNotEmpty') || constraints.includes('minLength')) {
        return { name: 'required' };
      }
      return constraints.includes('maxLength') ? { name: 'maxLength' } : {};
    case 'slug':
      return constraints.includes('matches') ? { slug: 'pattern' } : {};
    case 'startsOn':
      return constraints.includes('matches') ? { startsOn: 'invalid' } : {};
    case 'endsOn':
      return constraints.includes('matches') ? { endsOn: 'invalid' } : {};
    default:
      return {};
  }
}

/**
 * The problems the API reports on the form's fields (`400 VALIDATION_FAILED` with `details.fields`),
 * or `undefined` when the error is anything else or names no known field and rule; then the caller
 * shows it as a general error (for example `TOURNAMENT_NAME_TAKEN` or a date rule code).
 */
export function tournamentProblemsOf(error: unknown): TournamentFormProblems | undefined {
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  let problems: TournamentFormProblems = {};
  for (const { field, constraints } of error.details.fields) {
    // The first report of a field wins; the API sends each field once.
    problems = { ...apiProblems(field, constraints), ...problems };
  }
  return firstTournamentProblemField(problems) === undefined ? undefined : problems;
}

/**
 * Text of the problem of `field`, with the limits of the contracts and, for the dates, the range the
 * season's year allows (`tournamentDateBounds`); `formatDate` writes a calendar date for people.
 */
export function tournamentProblemText(
  field: TournamentField,
  problems: TournamentFormProblems,
  seasonYear: number | undefined,
  t: TranslateFunction,
  formatDate: (date: string) => string,
): string | undefined {
  switch (field) {
    case 'seasonId':
      return problems.seasonId === undefined ? undefined : t('tournaments.form.problems.seasonRequired');
    case 'categoryId':
      return problems.categoryId === undefined ? undefined : t('tournaments.form.problems.categoryRequired');
    case 'name':
      if (problems.name === undefined) {
        return undefined;
      }
      return problems.name === 'required'
        ? t('tournaments.form.problems.nameRequired')
        : t('tournaments.form.problems.nameMaxLength', { max: TOURNAMENT_LIMITS.name.maxLength });
    case 'slug':
      if (problems.slug === undefined) {
        return undefined;
      }
      return problems.slug === 'required'
        ? t('tournaments.form.problems.slugRequired')
        : t('tournaments.form.problems.slugPattern');
    case 'startsOn':
      return startsOnText(problems.startsOn, seasonYear, t, formatDate);
    case 'endsOn':
      return endsOnText(problems.endsOn, seasonYear, t, formatDate);
  }
}

function startsOnText(
  problem: StartsOnProblem | undefined,
  seasonYear: number | undefined,
  t: TranslateFunction,
  formatDate: (date: string) => string,
): string | undefined {
  switch (problem) {
    case undefined:
      return undefined;
    case 'required':
      return t('tournaments.form.problems.startsOnRequired');
    case 'invalid':
      return t('tournaments.form.problems.dateInvalid');
    case 'outsideSeasonYear': {
      if (seasonYear === undefined) {
        return t('baseballErrors.TOURNAMENT_START_OUTSIDE_SEASON_YEAR');
      }
      const bounds = tournamentDateBounds(seasonYear);
      return t('tournaments.form.problems.startsOnOutsideSeasonYear', {
        from: formatDate(bounds.startsFrom),
        until: formatDate(bounds.startsUntil),
      });
    }
  }
}

function endsOnText(
  problem: EndsOnProblem | undefined,
  seasonYear: number | undefined,
  t: TranslateFunction,
  formatDate: (date: string) => string,
): string | undefined {
  switch (problem) {
    case undefined:
      return undefined;
    case 'required':
      return t('tournaments.form.problems.endsOnRequired');
    case 'invalid':
      return t('tournaments.form.problems.dateInvalid');
    case 'beforeStart':
      return t('tournaments.form.problems.endsOnBeforeStart');
    case 'tooLate':
      return seasonYear === undefined
        ? t('baseballErrors.TOURNAMENT_END_TOO_LATE')
        : t('tournaments.form.problems.endsOnTooLate', {
            until: formatDate(tournamentDateBounds(seasonYear).endsUntil),
          });
  }
}
