import type { UpdateExampleRequest } from '@baseball-tournaments/contracts/core';
import { PartialType } from '@nestjs/swagger';
import { assertAtLeastOneField } from '../../../common/validation/at-least-one-field';
import type { UpdateExampleInput } from '../example.types';
import { CreateExampleDto } from './create-example.dto';

/**
 * Body of `PATCH /api/organizations/:organizationId/examples/:id`: the fields of `CreateExampleDto`, all optional, with the same
 * validators, transforms (trim) and OpenAPI metadata. A missing field keeps its value; `null` is
 * rejected, not stored. An empty (after trim) `description` removes it. `skipNullProperties: false` makes the fields optional with
 * `ValidateIf(value !== undefined)` instead of `@IsOptional()` (same rule as `@IsOptionalButNotNull()`).
 * A body without any field is rejected by `toUpdateExampleInput`.
 */
export class UpdateExampleDto
  extends PartialType(CreateExampleDto, { skipNullProperties: false })
  implements UpdateExampleRequest {}

/** Every field a PATCH may change; `toUpdateExampleInput` requires at least one of them. */
const UPDATABLE_FIELDS = ['name', 'description'] as const satisfies readonly (keyof UpdateExampleDto)[];

/**
 * The service input of a validated body. It copies only the defined fields: DTO class fields exist
 * on the instance even when the body omits them, and a `$set` with `undefined` must not touch the
 * document. An empty (after trim) `description` becomes `null`, which the input defines as "remove
 * the field" (`$unset`), so `''` is never stored. A body with no field → 400 VALIDATION_FAILED
 * (`atLeastOneField`).
 */
export function toUpdateExampleInput(dto: UpdateExampleDto): UpdateExampleInput {
  assertAtLeastOneField(dto, UPDATABLE_FIELDS);
  return {
    ...(dto.name === undefined ? {} : { name: dto.name }),
    ...(dto.description === undefined ? {} : { description: dto.description === '' ? null : dto.description }),
  };
}
