import { textLength } from '@baseball-tournaments/contracts/core';
import { ValidateBy, type ValidationOptions } from 'class-validator';

/**
 * Constraint keys of a text that is too short or too long, reported in `details.fields[].constraints`.
 * The same keys class-validator's `@MinLength`/`@MaxLength` use, so the web keeps translating them,
 * and the same kinds the schema validators (`textLengthValidators`) report from the database.
 */
export const TEXT_LENGTH_CONSTRAINTS = {
  MIN_LENGTH: 'minLength',
  MAX_LENGTH: 'maxLength',
} as const;

/**
 * Fails when a string has fewer than `min` code points (`textLength`), or the value is not a string.
 *
 * Use it instead of class-validator's `@MinLength`/`@Length`: those count with `validator.isLength`,
 * which also discounts variation selectors ("❤️" is 1 there), so they would disagree with the web and
 * the schema, which count code points.
 */
export function MinTextLength(min: number, validationOptions?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: TEXT_LENGTH_CONSTRAINTS.MIN_LENGTH,
      constraints: [min],
      validator: {
        validate: (value: unknown): boolean => typeof value === 'string' && textLength(value) >= min,
        defaultMessage: (): string => `$property must have at least ${String(min)} characters`,
      },
    },
    validationOptions,
  );
}

/**
 * Fails when a string has more than `max` code points (`textLength`), or the value is not a string.
 * Use it instead of class-validator's `@MaxLength`/`@Length` (see `MinTextLength`).
 */
export function MaxTextLength(max: number, validationOptions?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: TEXT_LENGTH_CONSTRAINTS.MAX_LENGTH,
      constraints: [max],
      validator: {
        validate: (value: unknown): boolean => typeof value === 'string' && textLength(value) <= max,
        defaultMessage: (): string => `$property must have at most ${String(max)} characters`,
      },
    },
    validationOptions,
  );
}
