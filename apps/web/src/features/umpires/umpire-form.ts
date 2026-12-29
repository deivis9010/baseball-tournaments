import {
  type CreateUmpireRequest,
  UMPIRE_LIMITS,
  type UmpireResponse,
  type UpdateUmpireRequest,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../core/http/error-codes';
import { isValidationErrorDetails } from '../../core/http/is-validation-error-details';
import type { TranslateFunction } from '../../core/i18n/types';

/** Values of the umpire form, as typed (not trimmed yet). An umpire is only a name. */
export interface UmpireFormValues {
  readonly name: string;
}

export const EMPTY_UMPIRE_FORM: UmpireFormValues = { name: '' };

/** What is wrong with the name, as the form shows it next to the field. */
export type UmpireNameProblem = 'required' | 'maxLength';

export interface UmpireFormProblems {
  readonly name?: UmpireNameProblem;
}

/** The values of an existing umpire, to edit them. */
export function umpireFormValuesOf(umpire: UmpireResponse): UmpireFormValues {
  return { name: umpire.name };
}

/**
 * Checks the limits of the contracts before sending (`UMPIRE_LIMITS`), on the trimmed name and counted
 * with `textLength`, as the API does. Only a convenience: the API checks everything again.
 */
export function checkUmpireForm(values: UmpireFormValues): UmpireFormProblems {
  const length = textLength(values.name.trim());
  if (length < UMPIRE_LIMITS.name.minLength) {
    return { name: 'required' };
  }
  return length > UMPIRE_LIMITS.name.maxLength ? { name: 'maxLength' } : {};
}

/** Body of the create request: the trimmed name. */
export function toCreateUmpireRequest(values: UmpireFormValues): CreateUmpireRequest {
  return { name: values.name.trim() };
}

/** Body of the update request: the trimmed name when it changed; `undefined` when nothing changed. */
export function toUpdateUmpireRequest(
  umpire: UmpireResponse,
  values: UmpireFormValues,
): UpdateUmpireRequest | undefined {
  const name = values.name.trim();
  return name === umpire.name ? undefined : { name };
}

/**
 * The problem of the name the API reports (`400 VALIDATION_FAILED` with `details.fields` on `name`:
 * `isNotEmpty`, `minLength` or `maxLength`), or `undefined` when the error is anything else; then the
 * caller shows it as a general error (for example `UMPIRE_NAME_TAKEN`).
 */
export function umpireProblemsOf(error: unknown): UmpireFormProblems | undefined {
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  const reported = error.details.fields.find(({ field }) => field === 'name');
  if (reported === undefined) {
    return undefined;
  }
  const { constraints } = reported;
  if (constraints.includes('isNotEmpty') || constraints.includes('minLength')) {
    return { name: 'required' };
  }
  return constraints.includes('maxLength') ? { name: 'maxLength' } : undefined;
}

/** Text of the problem of the name, with the limit of the contracts; `undefined` without a problem. */
export function umpireProblemText(problems: UmpireFormProblems, t: TranslateFunction): string | undefined {
  switch (problems.name) {
    case undefined:
      return undefined;
    case 'required':
      return t('umpires.form.problems.nameRequired');
    case 'maxLength':
      return t('umpires.form.problems.nameMaxLength', { max: UMPIRE_LIMITS.name.maxLength });
  }
}
