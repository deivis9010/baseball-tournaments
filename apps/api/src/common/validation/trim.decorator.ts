import { Transform } from 'class-transformer';

/**
 * Trims a string property when the global ValidationPipe transforms the body (`transform: true`),
 * before the validators run: `@MaxTextLength`/`@IsNotEmpty` see the trimmed value, so a value of only
 * spaces is rejected by the DTO instead of reaching the database. Any other type is left untouched,
 * so `@IsString()` still rejects it (a number is never turned into a string).
 *
 * `PartialType`/`PickType` copy it, like the validators, to the derived DTOs.
 */
export const Trim = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));
