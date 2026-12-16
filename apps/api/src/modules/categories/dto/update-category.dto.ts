import type { UpdateCategoryRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { assertAtLeastOneField } from '../../../common/validation/at-least-one-field';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import type { UpdateCategoryInput } from '../categories.types';
import { CreateCategoryDto } from './create-category.dto';

/**
 * Body of `PATCH /api/organizations/:organizationId/categories/:id`: the fields of `CreateCategoryDto`,
 * all optional with the same validators, plus `active` (`false` deactivates, `true` reactivates). A
 * missing field keeps its value; `null` is rejected. An empty (after trim) `slug` or `description`
 * removes it. A body without any field is rejected by `toUpdateCategoryInput`.
 */
export class UpdateCategoryDto
  extends PartialType(CreateCategoryDto, { skipNullProperties: false })
  implements UpdateCategoryRequest
{
  @ApiPropertyOptional({ description: '`false` deactivates the category, `true` reactivates it.' })
  @IsOptionalButNotNull()
  @IsBoolean()
  readonly active?: boolean;
}

/** Every field a PATCH may change; `toUpdateCategoryInput` requires at least one of them. */
const UPDATABLE_FIELDS = [
  'name',
  'slug',
  'description',
  'active',
] as const satisfies readonly (keyof UpdateCategoryDto)[];

/**
 * The service input of a validated body: only the defined fields, an empty `slug` or `description`
 * as `null` ("remove the field"). A body with no field → 400 VALIDATION_FAILED (`atLeastOneField`).
 */
export function toUpdateCategoryInput(dto: UpdateCategoryDto): UpdateCategoryInput {
  assertAtLeastOneField(dto, UPDATABLE_FIELDS);
  return {
    ...(dto.name === undefined ? {} : { name: dto.name }),
    ...(dto.slug === undefined ? {} : { slug: dto.slug === '' ? null : dto.slug }),
    ...(dto.description === undefined ? {} : { description: dto.description === '' ? null : dto.description }),
    ...(dto.active === undefined ? {} : { active: dto.active }),
  };
}
