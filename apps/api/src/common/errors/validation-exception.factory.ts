import { HttpStatus } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { AppError } from './app-error';
import { ERROR_CODES } from './error-codes';
import type { FieldError, ValidationErrorDetails } from './error-response';

/** Most invalid fields reported in one error, so a huge body cannot produce a huge reply. */
export const MAX_FIELD_ERRORS = 50;

/** Reported instead of a field path that is not safe to reflect back to the client. */
export const INVALID_FIELD_PLACEHOLDER = '<invalid-field>';

/** Field paths are client input (unknown keys, nested keys); only plain identifiers are echoed. */
const SAFE_FIELD_PATH = /^[A-Za-z0-9_.]{1,64}$/;

/**
 * `exceptionFactory` of the global `ValidationPipe`. It reports the constraint keys (for example
 * `isString`), never the messages, because messages may contain the rejected value and the web
 * translates the keys anyway.
 */
export function validationExceptionFactory(errors: readonly ValidationError[]): AppError {
  const fields = collectFieldErrors(errors, '');
  const details: ValidationErrorDetails =
    fields.length > MAX_FIELD_ERRORS ? { fields: fields.slice(0, MAX_FIELD_ERRORS), truncated: true } : { fields };
  return new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
}

/** Flattens nested errors into dotted paths: `address.street`, `items.0.name`. */
function collectFieldErrors(errors: readonly ValidationError[], parentPath: string): FieldError[] {
  return errors.flatMap((error) => {
    const path = parentPath === '' ? error.property : `${parentPath}.${error.property}`;
    const constraints = Object.keys(error.constraints ?? {});
    const own: FieldError[] = constraints.length > 0 ? [{ field: toSafeField(path), constraints }] : [];
    return [...own, ...collectFieldErrors(error.children ?? [], path)];
  });
}

/** The field path itself when it is safe to reflect back to the client, otherwise the placeholder. */
export function toSafeField(path: string): string {
  return SAFE_FIELD_PATH.test(path) ? path : INVALID_FIELD_PLACEHOLDER;
}
