import { type FieldError, MAX_FIELD_ERRORS, type ValidationErrorDetails } from '@baseball-tournaments/contracts/core';
import { toSafeField } from '../errors/validation-exception.factory';

/** Constraint reported for a value Mongoose could not cast to the type of its path. */
export const CAST_CONSTRAINT = 'cast';

/** Constraint reported for a validator kind that is not a plain identifier (`user defined`, for example). */
export const GENERIC_CONSTRAINT = 'isValid';

/** Validator kinds that are safe to echo as a constraint key (`required`, `maxlength`, `enum`...). */
const SAFE_KIND = /^[A-Za-z]{1,32}$/;

/** The fields of a Mongoose `CastError` / `ValidatorError` the mapper reads (never `value` or `message`). */
interface PathError {
  readonly name: string;
  readonly path: string;
  readonly kind?: unknown;
}

/**
 * `details` of a 400 VALIDATION_FAILED for a Mongoose `CastError` or `ValidationError`, or
 * `undefined` for any other error (including `StrictModeError`, which is a bug in our code and must
 * stay a 500).
 *
 * It lives in `common/database`, next to `isDuplicateKeyError`, and checks the shape (`name` plus
 * the fields it reads) instead of `instanceof mongoose.Error.*`: the filter stays free of Mongoose,
 * and it works even if Mongoose is loaded twice. Only the path (through `toSafeField`) and a
 * constraint key are reported: `cast` for a cast failure, the validator kind (`required`,
 * `maxlength`...) for a validator, `isValid` when the kind is not a plain identifier. The rejected
 * value and Mongoose's messages (which quote it) are never used.
 */
export function toMongooseValidationDetails(error: unknown): ValidationErrorDetails | undefined {
  if (!(error instanceof Error)) return undefined;
  if (isPathError(error) && error.name === 'CastError') {
    return { fields: [{ field: toSafeField(error.path), constraints: [CAST_CONSTRAINT] }] };
  }
  if (error.name === 'ValidationError' && 'errors' in error) {
    const fields = fieldErrorsOf(error.errors);
    if (fields === undefined || fields.length === 0) return undefined;
    return fields.length > MAX_FIELD_ERRORS
      ? { fields: fields.slice(0, MAX_FIELD_ERRORS), truncated: true }
      : { fields };
  }
  return undefined;
}

/** The field errors of `ValidationError.errors`, or `undefined` when it does not have that shape. */
function fieldErrorsOf(errors: unknown): FieldError[] | undefined {
  if (typeof errors !== 'object' || errors === null) return undefined;
  const fields: FieldError[] = [];
  for (const entry of Object.values(errors)) {
    if (!isPathError(entry)) return undefined;
    fields.push({ field: toSafeField(entry.path), constraints: [constraintOf(entry)] });
  }
  return fields;
}

function constraintOf(error: PathError): string {
  if (error.name === 'CastError') return CAST_CONSTRAINT;
  return typeof error.kind === 'string' && SAFE_KIND.test(error.kind) ? error.kind : GENERIC_CONSTRAINT;
}

function isPathError(value: unknown): value is PathError {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    typeof value.name === 'string' &&
    'path' in value &&
    typeof value.path === 'string'
  );
}
