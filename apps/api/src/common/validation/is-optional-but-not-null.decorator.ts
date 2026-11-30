import { ValidateIf } from 'class-validator';

/**
 * Marks a property as optional: when it is missing (`undefined`) its other validators are skipped.
 *
 * Unlike `@IsOptional()`, which skips validation for `undefined` AND `null`, a `null` value is still
 * validated, so `@IsString()` and friends reject it. Otherwise `null` would pass the DTO, reach
 * `$set` and be stored and returned as `null`, breaking types like `description?: string`.
 * Use it for every optional body field that has no meaning for `null`.
 */
export const IsOptionalButNotNull = (): PropertyDecorator =>
  ValidateIf((_object: object, value: unknown) => value !== undefined);
