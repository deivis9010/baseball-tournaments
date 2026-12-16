import { CATEGORY_LIMITS, type CreateCategoryRequest, SLUG_PATTERN } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches, ValidateIf } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreateCategoryInput } from '../categories.types';

/**
 * Body of `POST /api/organizations/:organizationId/categories`. Limits come from the contracts, so the
 * DTO, the schema and the web forms agree. Strings are trimmed before validation, so a name of only
 * spaces fails `isNotEmpty`. `slug` and `description` may be omitted but not `null`; an empty one
 * (only spaces included) means "none" (see `toCreateCategoryInput`). A non-empty `slug` must match
 * `SLUG_PATTERN` (`matches`).
 */
export class CreateCategoryDto implements CreateCategoryRequest {
  @ApiProperty({
    minLength: CATEGORY_LIMITS.name.minLength,
    maxLength: CATEGORY_LIMITS.name.maxLength,
    example: 'Fake Aluminum',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(CATEGORY_LIMITS.name.maxLength)
  readonly name!: string;

  @ApiPropertyOptional({ pattern: SLUG_PATTERN.source, example: 'fake-aluminum' })
  @Trim()
  @ValidateIf((_object: object, value: unknown) => value !== undefined && value !== '')
  @IsString()
  @Matches(SLUG_PATTERN)
  readonly slug?: string;

  @ApiPropertyOptional({ maxLength: CATEGORY_LIMITS.description.maxLength })
  @Trim()
  @IsOptionalButNotNull()
  @IsString()
  @MaxTextLength(CATEGORY_LIMITS.description.maxLength)
  readonly description?: string;
}

/** The service input of a validated body. An omitted or empty `slug` / `description` stays absent. */
export function toCreateCategoryInput(dto: CreateCategoryDto): CreateCategoryInput {
  return {
    name: dto.name,
    ...(dto.slug === undefined || dto.slug === '' ? {} : { slug: dto.slug }),
    ...(dto.description === undefined || dto.description === '' ? {} : { description: dto.description }),
  };
}
