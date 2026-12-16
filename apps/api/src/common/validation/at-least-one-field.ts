import { ERROR_CODES, type ValidationErrorDetails } from '@baseball-tournaments/contracts/core';
import { HttpStatus } from '@nestjs/common';
import { AppError } from '../errors/app-error';

/** Constraint key reported on every updatable field when a body changes none of them. */
export const AT_LEAST_ONE_FIELD = 'atLeastOneField';

/**
 * Rejects a partial update that changes nothing: when every field of `fields` is `undefined` in
 * `dto`, it throws 400 VALIDATION_FAILED with each field and the `atLeastOneField` constraint, the
 * same shape the global ValidationPipe uses, so the web handles both alike.
 *
 * class-validator has no class-level constraints and the optional fields of a PATCH DTO skip their
 * validators when missing, so this runs in the DTO → input mapping, right after the pipe. Call it
 * with every field the DTO accepts.
 */
export function assertAtLeastOneField<T extends object>(dto: T, fields: readonly (keyof T & string)[]): void {
  if (fields.some((field) => dto[field] !== undefined)) return;
  throw atLeastOneFieldError(fields);
}

/**
 * The 400 VALIDATION_FAILED of `assertAtLeastOneField`, for a check that needs more than the DTO (for
 * example a change that turns out to change nothing). `fields` are the reported paths (`changes.name`).
 */
export function atLeastOneFieldError(fields: readonly string[]): AppError {
  const details: ValidationErrorDetails = {
    fields: fields.map((field) => ({ field, constraints: [AT_LEAST_ONE_FIELD] })),
  };
  return new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
}
