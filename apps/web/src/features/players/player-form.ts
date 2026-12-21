import {
  type CreatePlayerRequest,
  HANDEDNESS,
  type Handedness,
  PLAYER_LIMITS,
  type PlayerResponse,
  type UpdatePlayerRequest,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../core/http/error-codes';
import { isValidationErrorDetails } from '../../core/http/is-validation-error-details';
import type { TranslateFunction } from '../../core/i18n/types';

/** A side, or an empty text for "unknown" (also what removes it in the API). */
export type HandednessValue = Handedness | '';

/** Values of the player form, names as typed (not trimmed yet). */
export interface PlayerFormValues {
  readonly firstName: string;
  readonly lastName: string;
  readonly bats: HandednessValue;
  readonly throws: HandednessValue;
}

export const EMPTY_PLAYER_FORM: PlayerFormValues = { firstName: '', lastName: '', bats: '', throws: '' };

/** The options of `bats` and `throws`, "unknown" first. */
export const HANDEDNESS_OPTIONS: readonly HandednessValue[] = [
  '',
  HANDEDNESS.RIGHT,
  HANDEDNESS.LEFT,
  HANDEDNESS.SWITCH,
];

export function isHandednessValue(value: string): value is HandednessValue {
  return HANDEDNESS_OPTIONS.some((option) => option === value);
}

/** The text fields, in the order they are shown (the first with a problem gets the focus). */
export const PLAYER_NAME_FIELDS = ['firstName', 'lastName'] as const;

export type PlayerNameField = (typeof PLAYER_NAME_FIELDS)[number];

/** What is wrong with a name, as the form shows it next to the field. */
export type PlayerNameProblem = 'required' | 'maxLength';

export type PlayerFormProblems = Readonly<Partial<Record<PlayerNameField, PlayerNameProblem>>>;

/** The values of an existing player, to edit them. An unknown side is the empty option. */
export function playerFormValuesOf(player: PlayerResponse): PlayerFormValues {
  return {
    firstName: player.firstName,
    lastName: player.lastName,
    bats: player.bats ?? '',
    throws: player.throws ?? '',
  };
}

function nameProblem(field: PlayerNameField, value: string): PlayerNameProblem | undefined {
  const length = textLength(value.trim());
  if (length < PLAYER_LIMITS[field].minLength) {
    return 'required';
  }
  return length > PLAYER_LIMITS[field].maxLength ? 'maxLength' : undefined;
}

/**
 * Checks the rules of the contracts before sending (`PLAYER_LIMITS`), on the trimmed names and counted
 * with `textLength`, as the API does. Only a convenience: the API checks everything again.
 */
export function checkPlayerForm(values: PlayerFormValues): PlayerFormProblems {
  const firstName = nameProblem('firstName', values.firstName);
  const lastName = nameProblem('lastName', values.lastName);
  return {
    ...(firstName === undefined ? {} : { firstName }),
    ...(lastName === undefined ? {} : { lastName }),
  };
}

/** The first field with a problem, or `undefined` when the form is valid. */
export function firstPlayerProblemField(problems: PlayerFormProblems): PlayerNameField | undefined {
  return PLAYER_NAME_FIELDS.find((field) => problems[field] !== undefined);
}

/** Body of the create request: trimmed names, unknown sides left out. */
export function toCreatePlayerRequest(values: PlayerFormValues): CreatePlayerRequest {
  return {
    firstName: values.firstName.trim(),
    lastName: values.lastName.trim(),
    ...(values.bats === '' ? {} : { bats: values.bats }),
    ...(values.throws === '' ? {} : { throws: values.throws }),
  };
}

/**
 * Body of the update request: the revision the form started from and only the fields that changed (an
 * empty side removes it). `undefined` when nothing changed.
 */
export function toUpdatePlayerRequest(
  player: PlayerResponse,
  values: PlayerFormValues,
): UpdatePlayerRequest | undefined {
  const firstName = values.firstName.trim();
  const lastName = values.lastName.trim();
  const changes = {
    ...(firstName === player.firstName ? {} : { firstName }),
    ...(lastName === player.lastName ? {} : { lastName }),
    ...(values.bats === (player.bats ?? '') ? {} : { bats: values.bats }),
    ...(values.throws === (player.throws ?? '') ? {} : { throws: values.throws }),
  };
  return Object.keys(changes).length === 0 ? undefined : { revision: player.revision, ...changes };
}

/**
 * The problems the API reports on the names (`400 VALIDATION_FAILED` with `details.fields`), or
 * `undefined` when the error is anything else or names no known field and rule; then the caller shows
 * it as a general error (for example `PLAYER_REVISION_CONFLICT`).
 */
export function playerProblemsOf(error: unknown): PlayerFormProblems | undefined {
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  let problems: PlayerFormProblems = {};
  for (const { field, constraints } of error.details.fields) {
    const nameField = PLAYER_NAME_FIELDS.find((known) => known === field);
    if (nameField === undefined) {
      continue;
    }
    if (constraints.includes('isNotEmpty') || constraints.includes('minLength')) {
      problems = { ...problems, [nameField]: 'required' };
    } else if (constraints.includes('maxLength')) {
      problems = { ...problems, [nameField]: 'maxLength' };
    }
  }
  return firstPlayerProblemField(problems) === undefined ? undefined : problems;
}

/** Text of the problem of a name, with the limits of the contracts; `undefined` without a problem. */
export function playerProblemText(
  field: PlayerNameField,
  problems: PlayerFormProblems,
  t: TranslateFunction,
): string | undefined {
  const problem = problems[field];
  if (problem === undefined) {
    return undefined;
  }
  if (problem === 'maxLength') {
    return t('players.form.problems.maxLength', { max: PLAYER_LIMITS[field].maxLength });
  }
  return field === 'firstName'
    ? t('players.form.problems.firstNameRequired')
    : t('players.form.problems.lastNameRequired');
}
