import {
  type CreateOrganizationRequest,
  ERROR_CODES,
  ORGANIZATION_LIMITS,
  ORGANIZATION_SLUG_PATTERN,
  type OrganizationResponse,
  textLength,
  type UpdateOrganizationRequest,
} from '@baseball-tournaments/contracts/core';

import { ApiError } from '../http/api-error';
import { WEB_ERROR_CODES } from '../http/error-codes';
import { isValidationErrorDetails } from '../http/is-validation-error-details';
import type { TranslateFunction } from '../i18n/types';

/** Values of the organization form, as typed (not trimmed yet). */
export interface OrganizationFormValues {
  readonly name: string;
  readonly slug: string;
}

export const EMPTY_ORGANIZATION_FORM: OrganizationFormValues = { name: '', slug: '' };

export type OrganizationNameProblem = 'required' | 'maxLength';
/** `taken`: another organization already has the slug (`409 ORGANIZATION_SLUG_TAKEN`). */
export type OrganizationSlugProblem = 'required' | 'minLength' | 'maxLength' | 'pattern' | 'taken';

export interface OrganizationFormProblems {
  readonly name?: OrganizationNameProblem;
  readonly slug?: OrganizationSlugProblem;
}

/** The fields of the form, in the order they are shown (the first with a problem gets the focus). */
export const ORGANIZATION_FIELDS = ['name', 'slug'] as const;

export type OrganizationField = (typeof ORGANIZATION_FIELDS)[number];

/** The values of an existing organization, to edit them. */
export function organizationFormValuesOf(organization: OrganizationResponse): OrganizationFormValues {
  return { name: organization.name, slug: organization.slug };
}

function slugProblemOf(slug: string): OrganizationSlugProblem | undefined {
  const length = textLength(slug);
  if (length === 0) {
    return 'required';
  }
  if (length < ORGANIZATION_LIMITS.slug.minLength) {
    return 'minLength';
  }
  if (length > ORGANIZATION_LIMITS.slug.maxLength) {
    return 'maxLength';
  }
  return ORGANIZATION_SLUG_PATTERN.test(slug) ? undefined : 'pattern';
}

/**
 * Checks the limits of the contracts before sending (`ORGANIZATION_LIMITS`, `ORGANIZATION_SLUG_PATTERN`),
 * on the trimmed values and counted in code points with `textLength`, as the API does. The slug field
 * already makes what is typed lowercase (`toSlugInput`), so a capital letter never gets here from the
 * form; the pattern still rejects one. Only a convenience: the API checks everything again.
 */
export function checkOrganizationForm(values: OrganizationFormValues): OrganizationFormProblems {
  const name = values.name.trim();
  let nameProblem: OrganizationNameProblem | undefined;
  if (textLength(name) < ORGANIZATION_LIMITS.name.minLength) {
    nameProblem = 'required';
  } else if (textLength(name) > ORGANIZATION_LIMITS.name.maxLength) {
    nameProblem = 'maxLength';
  }
  const slugProblem = slugProblemOf(values.slug.trim());
  return {
    ...(nameProblem === undefined ? {} : { name: nameProblem }),
    ...(slugProblem === undefined ? {} : { slug: slugProblem }),
  };
}

/** The first field with a problem, or `undefined` when the form is valid. */
export function firstOrganizationProblemField(problems: OrganizationFormProblems): OrganizationField | undefined {
  return ORGANIZATION_FIELDS.find((field) => problems[field] !== undefined);
}

/** Body of the create request: trimmed values. */
export function toCreateOrganizationRequest(values: OrganizationFormValues): CreateOrganizationRequest {
  return { name: values.name.trim(), slug: values.slug.trim() };
}

/** Body of the update request: only the fields that changed, trimmed; `undefined` when nothing changed. */
export function toUpdateOrganizationRequest(
  organization: OrganizationResponse,
  values: OrganizationFormValues,
): UpdateOrganizationRequest | undefined {
  const name = values.name.trim();
  const slug = values.slug.trim();
  const body: UpdateOrganizationRequest = {
    ...(name === organization.name ? {} : { name }),
    ...(slug === organization.slug ? {} : { slug }),
  };
  return Object.keys(body).length === 0 ? undefined : body;
}

/**
 * The problem of one field from the constraint names the API reports on it (`isNotEmpty`, `isString`,
 * `minLength`, `maxLength`, `matches`); none for a field or rule the form does not know.
 */
function apiProblems(field: string, constraints: readonly string[]): OrganizationFormProblems {
  switch (field) {
    case 'name':
      if (constraints.includes('isNotEmpty') || constraints.includes('isString')) {
        return { name: 'required' };
      }
      return constraints.includes('maxLength') ? { name: 'maxLength' } : {};
    case 'slug':
      if (constraints.includes('isString')) {
        return { slug: 'required' };
      }
      if (constraints.includes('minLength')) {
        return { slug: 'minLength' };
      }
      if (constraints.includes('maxLength')) {
        return { slug: 'maxLength' };
      }
      return constraints.includes('matches') ? { slug: 'pattern' } : {};
    default:
      return {};
  }
}

/**
 * The problems of the form's fields in an API rejection: `409 ORGANIZATION_SLUG_TAKEN` on the slug, or
 * the fields of a `400 VALIDATION_FAILED` (`details.fields`). `undefined` when the error is anything else
 * or names no known field and rule; then the caller shows it as a general error.
 */
export function organizationProblemsOf(error: unknown): OrganizationFormProblems | undefined {
  if (!(error instanceof ApiError)) {
    return undefined;
  }
  if (error.code === ERROR_CODES.ORGANIZATION_SLUG_TAKEN) {
    return { slug: 'taken' };
  }
  if (error.code !== WEB_ERROR_CODES.VALIDATION_FAILED || !isValidationErrorDetails(error.details)) {
    return undefined;
  }
  let problems: OrganizationFormProblems = {};
  for (const { field, constraints } of error.details.fields) {
    // The first report of a field wins; the API sends each field once.
    problems = { ...apiProblems(field, constraints), ...problems };
  }
  return firstOrganizationProblemField(problems) === undefined ? undefined : problems;
}

/** Text of a problem of a field, with the limits of the contracts; `undefined` without a problem. */
export function organizationProblemText(
  field: OrganizationField,
  problems: OrganizationFormProblems,
  t: TranslateFunction,
): string | undefined {
  if (field === 'name') {
    switch (problems.name) {
      case undefined:
        return undefined;
      case 'required':
        return t('organizations.form.problems.nameRequired');
      case 'maxLength':
        return t('organizations.form.problems.nameMaxLength', { max: ORGANIZATION_LIMITS.name.maxLength });
    }
  }
  switch (problems.slug) {
    case undefined:
      return undefined;
    case 'required':
      return t('organizations.form.problems.slugRequired');
    case 'minLength':
      return t('organizations.form.problems.slugMinLength', { min: ORGANIZATION_LIMITS.slug.minLength });
    case 'maxLength':
      return t('organizations.form.problems.slugMaxLength', { max: ORGANIZATION_LIMITS.slug.maxLength });
    case 'pattern':
      return t('organizations.form.problems.slugPattern');
    case 'taken':
      return t('organizations.form.problems.slugTaken');
  }
}
