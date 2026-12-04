import { HttpStatus } from '@nestjs/common';
import {
  ERROR_CODES,
  type FieldError,
  INVALID_FIELD_PLACEHOLDER,
  MAX_FIELD_ERRORS,
  type ValidationErrorDetails,
} from '@baseball-tournaments/contracts/core';
import type { ValidationError } from 'class-validator';
import { AppError } from './app-error';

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
