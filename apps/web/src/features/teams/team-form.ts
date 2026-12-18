import {
  type CreateTeamRequest,
  HEX_COLOR_PATTERN,
  SLUG_PATTERN,
  TEAM_LIMITS,
  type TeamColors,
  type TeamResponse,
  type UpdateTeamRequest,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../core/http/error-codes';
import { isValidationErrorDetails } from '../../core/http/is-validation-error-details';
import type { TranslateFunction } from '../../core/i18n/types';

/** Values of the team form, as typed (not trimmed yet). Colors are the text of the hex fields. */
export interface TeamFormValues {
  readonly name: string;
  readonly slug: string;
  readonly primary: string;
  readonly secondary: string;
}

/** A new team starts with a dark primary color and no secondary one. */
export const EMPTY_TEAM_FORM: TeamFormValues = { name: '', slug: '', primary: '#000000', secondary: '' };

/** What is wrong with each field, as the form shows it next to the field. */
export type TeamNameProblem = 'required' | 'maxLength';
export type TeamSlugProblem = 'required' | 'pattern';
export type ColorProblem = 'required' | 'pattern';

export interface TeamFormProblems {
  readonly name?: TeamNameProblem;
  readonly slug?: TeamSlugProblem;
  readonly primary?: ColorProblem;
  readonly secondary?: ColorProblem;
}

/** The fields of the form, in the order they are shown (the first with a problem gets the focus). */
export const TEAM_FIELDS = ['name', 'slug', 'primary', 'secondary'] as const;

export type TeamField = (typeof TEAM_FIELDS)[number];

export type ColorField = 'primary' | 'secondary';

/**
 * The color a text means, lowercase (`#rrggbb`), or `undefined` when it is not a valid hex color
 * (`HEX_COLOR_PATTERN`). The only way a typed or received color reaches a swatch or a color picker.
 */
export function hexColorOf(text: string | undefined): string | undefined {
  if (text === undefined) {
    return undefined;
  }
  const trimmed = text.trim();
  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed.toLowerCase() : undefined;
}

/** The values of an existing team, to edit them. A missing secondary color is an empty field. */
export function teamFormValuesOf(team: TeamResponse): TeamFormValues {
  return { name: team.name, slug: team.slug, primary: team.colors.primary, secondary: team.colors.secondary ?? '' };
}

/**
 * Checks the rules of the contracts before sending (`TEAM_LIMITS`, `SLUG_PATTERN`,
 * `HEX_COLOR_PATTERN`), on the trimmed values and counted with `textLength`, as the API does. Only a
 * convenience: the API checks everything again.
 */
export function checkTeamForm(values: TeamFormValues): TeamFormProblems {
  const name = values.name.trim();
  const slug = values.slug.trim();
  const primary = values.primary.trim();
  const secondary = values.secondary.trim();
  let nameProblem: TeamNameProblem | undefined;
  if (textLength(name) < TEAM_LIMITS.name.minLength) {
    nameProblem = 'required';
  } else if (textLength(name) > TEAM_LIMITS.name.maxLength) {
    nameProblem = 'maxLength';
  }
  let slugProblem: TeamSlugProblem | undefined;
  if (slug === '') {
    slugProblem = 'required';
  } else if (!SLUG_PATTERN.test(slug)) {
    slugProblem = 'pattern';
  }
  let primaryProblem: ColorProblem | undefined;
  if (primary === '') {
    primaryProblem = 'required';
  } else if (hexColorOf(primary) === undefined) {
    primaryProblem = 'pattern';
  }
  return {
    ...(nameProblem === undefined ? {} : { name: nameProblem }),
    ...(slugProblem === undefined ? {} : { slug: slugProblem }),
    ...(primaryProblem === undefined ? {} : { primary: primaryProblem }),
    ...(secondary === '' || hexColorOf(secondary) !== undefined ? {} : { secondary: 'pattern' as const }),
  };
}

/** The first field with a problem, or `undefined` when the form is valid. */
export function firstTeamProblemField(problems: TeamFormProblems): TeamField | undefined {
  return TEAM_FIELDS.find((field) => problems[field] !== undefined);
}

/** The colors of checked values, lowercase like the API stores them; an empty secondary left out. */
function colorsOf(values: TeamFormValues): TeamColors {
  const primary = hexColorOf(values.primary) ?? values.primary.trim();
  const secondary = values.secondary.trim();
  return {
    primary,
    ...(secondary === '' ? {} : { secondary: hexColorOf(secondary) ?? secondary }),
  };
}

/** Body of the create request: trimmed values and lowercase colors. */
export function toCreateTeamRequest(values: TeamFormValues): CreateTeamRequest {
  return { name: values.name.trim(), slug: values.slug.trim(), colors: colorsOf(values) };
}

/**
 * Body of the update request: only the fields that changed, trimmed. `colors` replaces the whole
 * object in the API, so when either color changed both are sent (a cleared secondary is left out,
 * which removes it). `undefined` when nothing changed.
 */
export function toUpdateTeamRequest(team: TeamResponse, values: TeamFormValues): UpdateTeamRequest | undefined {
  const name = values.name.trim();
  const slug = values.slug.trim();
  const colors = colorsOf(values);
  const sameColors = colors.primary === team.colors.primary && colors.secondary === team.colors.secondary;
  const body: UpdateTeamRequest = {
    ...(name === team.name ? {} : { name }),
    ...(slug === team.slug ? {} : { slug }),
    ...(sameColors ? {} : { colors }),
  };
  return Object.keys(body).length === 0 ? undefined : body;
}

/**
 * The problem of one field from the constraint names the API reports on it (`isNotEmpty`,
 * `minLength`, `maxLength`, `matches`; `colors.primary` and `colors.secondary` for the colors); none
 * for a field or rule the form does not know.
 */
function apiProblems(field: string, constraints: readonly string[]): TeamFormProblems {
  switch (field) {
    case 'name':
      if (constraints.includes('isNotEmpty') || constraints.includes('minLength')) {
        return { name: 'required' };
      }
      return constraints.includes('maxLength') ? { name: 'maxLength' } : {};
    case 'slug':
      return constraints.includes('matches') ? { slug: 'pattern' } : {};
    case 'colors.primary':
      return constraints.includes('matches') ? { primary: 'pattern' } : {};
    case 'colors.secondary':
      return constraints.includes('matches') ? { secondary: 'pattern' } : {};
    default:
      return {};
  }
}

/**
 * The problems the API reports on the form's fields (`400 VALIDATION_FAILED` with `details.fields`),
 * or `undefined` when the error is anything else or names no known field and rule; then the caller
 * shows it as a general error (for example `TEAM_SLUG_TAKEN`).
 */
export function teamProblemsOf(error: unknown): TeamFormProblems | undefined {
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  let problems: TeamFormProblems = {};
  for (const { field, constraints } of error.details.fields) {
    // The first report of a field wins; the API sends each field once.
    problems = { ...apiProblems(field, constraints), ...problems };
  }
  return firstTeamProblemField(problems) === undefined ? undefined : problems;
}

/** Text of a problem of a field, with the limits of the contracts; `undefined` without a problem. */
export function teamProblemText(
  field: TeamField,
  problems: TeamFormProblems,
  t: TranslateFunction,
): string | undefined {
  switch (field) {
    case 'name':
      if (problems.name === undefined) {
        return undefined;
      }
      return problems.name === 'required'
        ? t('teams.form.problems.nameRequired')
        : t('teams.form.problems.nameMaxLength', { max: TEAM_LIMITS.name.maxLength });
    case 'slug':
      if (problems.slug === undefined) {
        return undefined;
      }
      return problems.slug === 'required'
        ? t('teams.form.problems.slugRequired')
        : t('teams.form.problems.slugPattern');
    case 'primary':
    case 'secondary': {
      const problem = problems[field];
      if (problem === undefined) {
        return undefined;
      }
      return problem === 'required' ? t('teams.form.problems.colorRequired') : t('teams.form.problems.colorPattern');
    }
  }
}
