import {
  CATEGORY_LIMITS,
  type CategoryResponse,
  type CreateCategoryRequest,
  SLUG_PATTERN,
  type UpdateCategoryRequest,
} from '@baseball-tournaments/contracts/baseball';

import { ApiError } from '../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../core/http/error-codes';
import { isValidationErrorDetails } from '../../core/http/is-validation-error-details';
import type { TranslateFunction } from '../../core/i18n/types';

/** Values of the category form, as typed (not trimmed yet). */
export interface CategoryFormValues {
  readonly name: string;
  readonly slug: string;
  readonly description: string;
}

export const EMPTY_CATEGORY_FORM: CategoryFormValues = { name: '', slug: '', description: '' };

/** What is wrong with each field, as the form shows it next to the field. */
export type NameProblem = 'required' | 'maxLength';
export type SlugProblem = 'pattern';
export type DescriptionProblem = 'maxLength';

export interface CategoryFormProblems {
  readonly name?: NameProblem;
  readonly slug?: SlugProblem;
  readonly description?: DescriptionProblem;
}

/** The fields of the form, in the order they are shown (the first with a problem gets the focus). */
export const CATEGORY_FIELDS = ['name', 'slug', 'description'] as const;

export type CategoryField = (typeof CATEGORY_FIELDS)[number];

/** Length in Unicode code points, as the API counts it, so the form and the API agree on the limits. */
function countCharacters(text: string): number {
  return Array.from(text).length;
}

/** The values of an existing category, to edit them. A missing slug or description is an empty field. */
export function categoryFormValuesOf(category: CategoryResponse): CategoryFormValues {
  return { name: category.name, slug: category.slug ?? '', description: category.description ?? '' };
}

/**
 * Checks the limits of the contracts before sending (`CATEGORY_LIMITS`, `SLUG_PATTERN`), on the trimmed
 * values as the API does. Only a convenience: the API checks everything again.
 */
export function checkCategoryForm(values: CategoryFormValues): CategoryFormProblems {
  const name = values.name.trim();
  const slug = values.slug.trim();
  const description = values.description.trim();
  let nameProblem: NameProblem | undefined;
  if (countCharacters(name) < CATEGORY_LIMITS.name.minLength) {
    nameProblem = 'required';
  } else if (countCharacters(name) > CATEGORY_LIMITS.name.maxLength) {
    nameProblem = 'maxLength';
  }
  return {
    ...(nameProblem === undefined ? {} : { name: nameProblem }),
    ...(slug === '' || SLUG_PATTERN.test(slug) ? {} : { slug: 'pattern' as const }),
    ...(countCharacters(description) > CATEGORY_LIMITS.description.maxLength
      ? { description: 'maxLength' as const }
      : {}),
  };
}

/** The first field with a problem, or `undefined` when the form is valid. */
export function firstProblemField(problems: CategoryFormProblems): CategoryField | undefined {
  return CATEGORY_FIELDS.find((field) => problems[field] !== undefined);
}

/** Body of the create request: trimmed values, an empty slug or description left out. */
export function toCreateCategoryRequest(values: CategoryFormValues): CreateCategoryRequest {
  const slug = values.slug.trim();
  const description = values.description.trim();
  return {
    name: values.name.trim(),
    ...(slug === '' ? {} : { slug }),
    ...(description === '' ? {} : { description }),
  };
}

/**
 * Body of the update request: only the fields that changed, trimmed. A slug or description that was
 * cleared is sent as `''`, which the API reads as "remove it". `undefined` when nothing changed.
 */
export function toUpdateCategoryRequest(
  category: CategoryResponse,
  values: CategoryFormValues,
): UpdateCategoryRequest | undefined {
  const name = values.name.trim();
  const slug = values.slug.trim();
  const description = values.description.trim();
  const body: UpdateCategoryRequest = {
    ...(name === category.name ? {} : { name }),
    ...(slug === (category.slug ?? '') ? {} : { slug }),
    ...(description === (category.description ?? '') ? {} : { description }),
  };
  return Object.keys(body).length === 0 ? undefined : body;
}

/**
 * The problem of one field from the class-validator constraint names the API reports on it
 * (`isNotEmpty`, `maxLength`, `matches`); none for a field or rule the form does not know.
 */
function apiProblems(field: string, constraints: readonly string[]): CategoryFormProblems {
  switch (field) {
    case 'name':
      if (constraints.includes('isNotEmpty')) {
        return { name: 'required' };
      }
      return constraints.includes('maxLength') ? { name: 'maxLength' } : {};
    case 'slug':
      return constraints.includes('matches') ? { slug: 'pattern' } : {};
    case 'description':
      return constraints.includes('maxLength') ? { description: 'maxLength' } : {};
    default:
      return {};
  }
}

/**
 * The problems the API reports on the form's fields (`400 VALIDATION_FAILED` with `details.fields`),
 * or `undefined` when the error is anything else or names no known field and rule; then the caller
 * shows it as a general error.
 */
export function categoryProblemsOf(error: unknown): CategoryFormProblems | undefined {
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  let problems: CategoryFormProblems = {};
  for (const { field, constraints } of error.details.fields) {
    // The first report of a field wins; the API sends each field once.
    problems = { ...apiProblems(field, constraints), ...problems };
  }
  return firstProblemField(problems) === undefined ? undefined : problems;
}

/** Text of a problem of the name, with the limit of the contracts. */
export function nameProblemText(problem: NameProblem, t: TranslateFunction): string {
  return problem === 'required'
    ? t('categories.form.problems.nameRequired')
    : t('categories.form.problems.nameMaxLength', { max: CATEGORY_LIMITS.name.maxLength });
}

/** Text of a problem of the slug. */
export function slugProblemText(_problem: SlugProblem, t: TranslateFunction): string {
  return t('categories.form.problems.slugPattern');
}

/** Text of a problem of the description, with the limit of the contracts. */
export function descriptionProblemText(_problem: DescriptionProblem, t: TranslateFunction): string {
  return t('categories.form.problems.descriptionMaxLength', { max: CATEGORY_LIMITS.description.maxLength });
}
