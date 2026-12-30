import type { LeagueDateTime } from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES, type ValidationErrorDetails } from '@baseball-tournaments/contracts/core';
import { HttpStatus } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';

/** Constraint reported on `startDate` or `startTime` when a body that needs both lacks one of them. */
export const START_TOGETHER_CONSTRAINT = 'isDefined';

/** The league date and time of a validated body, as the DTOs of the edit and the status change send it. */
export interface StartFields {
  readonly startDate?: string;
  readonly startTime?: string;
}

/** 400 VALIDATION_FAILED with `constraint` on each of `fields`. */
export function fieldsError(fields: readonly string[], constraint: string): AppError {
  const details: ValidationErrorDetails = { fields: fields.map((field) => ({ field, constraints: [constraint] })) };
  return new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
}

/**
 * The start of a body that sends `startDate` and `startTime` together (both or neither): the league
 * date and time, or `undefined` when neither is sent. Only one of them → 400 VALIDATION_FAILED with
 * `isDefined` on the missing one.
 */
export function startOf({ startDate, startTime }: StartFields): LeagueDateTime | undefined {
  if (startDate !== undefined && startTime === undefined) throw fieldsError(['startTime'], START_TOGETHER_CONSTRAINT);
  if (startDate === undefined && startTime !== undefined) throw fieldsError(['startDate'], START_TOGETHER_CONSTRAINT);
  return startDate === undefined || startTime === undefined ? undefined : { date: startDate, time: startTime };
}
