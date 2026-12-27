import { type CreateUserRequest, textLength } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../http/api-error';
import { WEB_ERROR_CODES } from '../http/error-codes';
import { isValidationErrorDetails } from '../http/is-validation-error-details';
import type { TranslateFunction } from '../i18n/types';

/**
 * Limits of the create account body, the same as the API's (`USER_EMAIL_MAX_LENGTH`, RFC 5321, and
 * `USER_DISPLAY_NAME_MAX_LENGTH`), counted in characters (code points) with `textLength`, as the API
 * counts them.
 */
export const ACCOUNT_LIMITS = {
  emailMaxLength: 254,
  displayNameMaxLength: 80,
} as const;

/** A light check before sending; the API decides whether the email is valid and free. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Values of the create account form, as typed (not trimmed yet). */
export interface AccountFormValues {
  readonly email: string;
  readonly displayName: string;
}

export const EMPTY_ACCOUNT_FORM: AccountFormValues = { email: '', displayName: '' };

export type EmailProblem = 'required' | 'invalid' | 'maxLength';
export type DisplayNameProblem = 'maxLength';

export interface AccountFormProblems {
  readonly email?: EmailProblem;
  readonly displayName?: DisplayNameProblem;
}

/** The fields of the form, in the order they are shown (the first with a problem gets the focus). */
export const ACCOUNT_FIELDS = ['email', 'displayName'] as const;

export type AccountField = (typeof ACCOUNT_FIELDS)[number];

/**
 * Checks the trimmed values before sending: the email is required, looks like one and fits; the display
 * name is optional and fits. Only a convenience: the API checks everything again.
 */
export function checkAccountForm(values: AccountFormValues): AccountFormProblems {
  const email = values.email.trim();
  const displayName = values.displayName.trim();
  let emailProblem: EmailProblem | undefined;
  if (email === '') {
    emailProblem = 'required';
  } else if (textLength(email) > ACCOUNT_LIMITS.emailMaxLength) {
    emailProblem = 'maxLength';
  } else if (!EMAIL_SHAPE.test(email)) {
    emailProblem = 'invalid';
  }
  return {
    ...(emailProblem === undefined ? {} : { email: emailProblem }),
    ...(textLength(displayName) > ACCOUNT_LIMITS.displayNameMaxLength ? { displayName: 'maxLength' as const } : {}),
  };
}

/** The first field with a problem, or `undefined` when the form is valid. */
export function firstAccountProblemField(problems: AccountFormProblems): AccountField | undefined {
  return ACCOUNT_FIELDS.find((field) => problems[field] !== undefined);
}

/** Body of the create request: trimmed values; an empty display name is left out. */
export function toCreateUserRequest(values: AccountFormValues): CreateUserRequest {
  const displayName = values.displayName.trim();
  return { email: values.email.trim(), ...(displayName === '' ? {} : { displayName }) };
}

/**
 * The problem of one field from the constraint names the API reports on it (`isEmail`, `maxLength`,
 * `isString`); none for a field or rule the form does not know.
 */
function apiProblems(field: string, constraints: readonly string[]): AccountFormProblems {
  switch (field) {
    case 'email':
      if (constraints.includes('maxLength')) {
        return { email: 'maxLength' };
      }
      return constraints.includes('isEmail') || constraints.includes('isString') ? { email: 'invalid' } : {};
    case 'displayName':
      return constraints.includes('maxLength') ? { displayName: 'maxLength' } : {};
    default:
      return {};
  }
}

/**
 * The problems the API reports on the form's fields (`400 VALIDATION_FAILED` with `details.fields`), or
 * `undefined` when the error is anything else or names no known field and rule; then the caller shows
 * it as a general error at the top (for example `USER_EMAIL_TAKEN`).
 */
export function accountProblemsOf(error: unknown): AccountFormProblems | undefined {
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  let problems: AccountFormProblems = {};
  for (const { field, constraints } of error.details.fields) {
    // The first report of a field wins; the API sends each field once.
    problems = { ...apiProblems(field, constraints), ...problems };
  }
  return firstAccountProblemField(problems) === undefined ? undefined : problems;
}

/** Text of a problem of a field, with the limits above; `undefined` without a problem. */
export function accountProblemText(
  field: AccountField,
  problems: AccountFormProblems,
  t: TranslateFunction,
): string | undefined {
  if (field === 'displayName') {
    return problems.displayName === undefined
      ? undefined
      : t('accounts.create.problems.displayNameMaxLength', { max: ACCOUNT_LIMITS.displayNameMaxLength });
  }
  switch (problems.email) {
    case undefined:
      return undefined;
    case 'required':
      return t('accounts.create.problems.emailRequired');
    case 'invalid':
      return t('accounts.create.problems.emailInvalid');
    case 'maxLength':
      return t('accounts.create.problems.emailMaxLength', { max: ACCOUNT_LIMITS.emailMaxLength });
  }
}
