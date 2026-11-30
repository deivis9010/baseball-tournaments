import { PartialType } from '@nestjs/swagger';
import { CreateExampleDto } from './create-example.dto';

/**
 * Body of `PATCH /api/examples/:id`: the fields of `CreateExampleDto`, all optional, with the same
 * validators and OpenAPI metadata. A missing field keeps its value; `null` is rejected, not stored.
 * `skipNullProperties: false` makes the fields optional with `ValidateIf(value !== undefined)`
 * instead of `@IsOptional()` (same rule as `@IsOptionalButNotNull()`).
 */
export class UpdateExampleDto extends PartialType(CreateExampleDto, { skipNullProperties: false }) {}
