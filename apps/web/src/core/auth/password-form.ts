import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../http/api-error';
import { WEB_ERROR_CODES } from '../http/error-codes';
import { isValidationErrorDetails } from '../http/is-validation-error-details';
import type { TranslateFunction } from '../i18n/types';

/** Field of the new password in the change and reset bodies (and in `details.fields`). */
export const NEW_PASSWORD_FIELD = 'newPassword';

/**
 * Rules of the password policy the API reports on `newPassword` (`details.fields[].constraints`). The
 * same keys as the API's `PASSWORD_CONSTRAINTS`; the length ones match class-validator's.
 */
export const PASSWORD_CONSTRAINTS = {
  MIN_LENGTH: 'minLength',
  MAX_LENGTH: 'maxLength',
  DIFFERS_FROM_EMAIL: 'differsFromEmail',
  DIFFERS_FROM_CURRENT: 'differsFromCurrent',
} as const;

export type PasswordConstraint = (typeof PASSWORD_CONSTRAINTS)[keyof typeof PASSWORD_CONSTRAINTS];

const KNOWN_CONSTRAINTS: readonly string[] = Object.values(PASSWORD_CONSTRAINTS);

function isPasswordConstraint(value: string): value is PasswordConstraint {
  return KNOWN_CONSTRAINTS.includes(value);
}

/** What is wrong with the new password, as the form shows it next to the field. */
export type NewPasswordProblem = 'required' | PasswordConstraint;

/** What is wrong with the confirmation of the new password. */
export type ConfirmationProblem = 'required' | 'mismatch';

/**
 * Length in Unicode code points, as the API counts it (an emoji is one character), so the form and
 * the API never disagree about the limits.
 */
function countCharacters(text: string): number {
  return Array.from(text).length;
}

/**
 * Checks the length policy of the contracts before sending. Only a convenience for the user: the API
 * checks the whole policy (also the rules that need the account) on every request.
 */
export function checkNewPassword(value: string): NewPasswordProblem | undefined {
  if (value === '') {
    return 'required';
  }
  const length = countCharacters(value);
  if (length < PASSWORD_MIN_LENGTH) {
    return PASSWORD_CONSTRAINTS.MIN_LENGTH;
  }
  if (length > PASSWORD_MAX_LENGTH) {
    return PASSWORD_CONSTRAINTS.MAX_LENGTH;
  }
  return undefined;
}

/** Checks that the confirmation repeats the new password exactly (passwords are never trimmed). */
export function checkConfirmation(newPassword: string, confirmation: string): ConfirmationProblem | undefined {
  if (confirmation === '') {
    return 'required';
  }
  return confirmation === newPassword ? undefined : 'mismatch';
}

/**
 * The first known rule of the policy that the API says `newPassword` breaks, or `undefined` when the
 * error is anything else (another code, other fields, unknown rules or details of an unexpected shape).
 */
export function newPasswordConstraintOf(error: unknown): PasswordConstraint | undefined {
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  for (const field of error.details.fields) {
    if (field.field === NEW_PASSWORD_FIELD) {
      const known = field.constraints.find(isPasswordConstraint);
      if (known !== undefined) {
        return known;
      }
    }
  }
  return undefined;
}

/** Text of a problem of the new password, with the limits of the contracts. */
export function newPasswordProblemText(problem: NewPasswordProblem, t: TranslateFunction): string {
  switch (problem) {
    case 'required':
      return t('auth.password.newRequired');
    case PASSWORD_CONSTRAINTS.MIN_LENGTH:
      return t('auth.password.constraints.minLength', { min: PASSWORD_MIN_LENGTH });
    case PASSWORD_CONSTRAINTS.MAX_LENGTH:
      return t('auth.password.constraints.maxLength', { max: PASSWORD_MAX_LENGTH });
    case PASSWORD_CONSTRAINTS.DIFFERS_FROM_EMAIL:
      return t('auth.password.constraints.differsFromEmail');
    case PASSWORD_CONSTRAINTS.DIFFERS_FROM_CURRENT:
      return t('auth.password.constraints.differsFromCurrent');
  }
}

/** Text of a problem of the confirmation. */
export function confirmationProblemText(problem: ConfirmationProblem, t: TranslateFunction): string {
  return problem === 'required' ? t('auth.password.confirmRequired') : t('auth.password.mismatch');
}
