import {
  MAX_FIELD_ERRORS,
  type ErrorDetails,
  type FieldError,
  type ValidationErrorDetails,
} from '@baseball-tournaments/contracts/core';

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');
}

function isFieldError(value: unknown): value is FieldError {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  return (
    'field' in value && typeof value.field === 'string' && 'constraints' in value && isStringArray(value.constraints)
  );
}

/**
 * Narrows the `details` of an `ApiError` to the `VALIDATION_FAILED` shape. `details` is optional even
 * on that code, so callers must check it before reading `details.fields`.
 *
 * More than `MAX_FIELD_ERRORS` fields is rejected: the API never sends more (it truncates and sets
 * `truncated: true`), so a longer list means the body did not come from the API as expected, and
 * rejecting it also bounds the work and the size of any list the UI would render.
 */
export function isValidationErrorDetails(details: ErrorDetails | undefined): details is ValidationErrorDetails {
  if (details === undefined) {
    return false;
  }
  const { fields } = details;
  if (!Array.isArray(fields) || fields.length > MAX_FIELD_ERRORS || !fields.every(isFieldError)) {
    return false;
  }
  return !('truncated' in details) || details.truncated === true;
}
