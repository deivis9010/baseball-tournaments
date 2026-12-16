import { textLength } from '@baseball-tournaments/contracts/core';
import { TEXT_LENGTH_CONSTRAINTS } from '../validation/text-length.decorator';

/** Limits of a text path, in code points (`textLength`). Either one may be left out. */
export interface TextLengthLimits {
  readonly min?: number;
  readonly max?: number;
}

/** A Mongoose validator object (`validate: [...]`); `type` becomes the `kind` of its `ValidatorError`. */
export interface TextLengthValidator {
  readonly validator: (value: unknown) => boolean;
  readonly type: string;
  readonly message: string;
}

/**
 * `validate` of a String schema path, instead of Mongoose's `minlength`/`maxlength`: those count
 * UTF-16 code units (an emoji is 2), so a name the web and the DTO accept could still fail here. These
 * count code points with `textLength`, like every other layer, and their kinds are the DTO's
 * constraint keys (`minLength`/`maxLength`), so a rejection by the database reaches the web as the
 * same `details.fields[].constraints` the DTO would have sent.
 *
 * A value that is not a string (`null`, for example) passes: the type and `required` cover it. The
 * messages never quote the value.
 */
export function textLengthValidators(limits: TextLengthLimits): TextLengthValidator[] {
  const validators: TextLengthValidator[] = [];
  const { min, max } = limits;
  if (min !== undefined) {
    validators.push({
      validator: (value: unknown): boolean => typeof value !== 'string' || textLength(value) >= min,
      type: TEXT_LENGTH_CONSTRAINTS.MIN_LENGTH,
      message: `{PATH} must have at least ${String(min)} characters`,
    });
  }
  if (max !== undefined) {
    validators.push({
      validator: (value: unknown): boolean => typeof value !== 'string' || textLength(value) <= max,
      type: TEXT_LENGTH_CONSTRAINTS.MAX_LENGTH,
      message: `{PATH} must have at most ${String(max)} characters`,
    });
  }
  return validators;
}
