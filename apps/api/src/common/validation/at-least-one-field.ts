import { HttpStatus } from '@nestjs/common';
import { AppError } from '../errors/app-error';
import { ERROR_CODES } from '../errors/error-codes';
import type { ValidationErrorDetails } from '../errors/error-response';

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
  const details: ValidationErrorDetails = {
    fields: fields.map((field) => ({ field, constraints: [AT_LEAST_ONE_FIELD] })),
  };
  throw new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
}
