import { type CreateSeasonRequest, SEASON_LIMITS, SEASON_YEAR_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsString, Max, Min } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreateSeasonInput } from '../seasons.types';

/**
 * Body of `POST /api/organizations/:organizationId/seasons`. Limits come from the contracts, so the
 * DTO, the schema and the web forms agree. `year` must be a JSON integer in `SEASON_YEAR_LIMITS`
 * (`"2026"` and `2026.5` fail `isInt`; the body is never converted). `name` is trimmed, may be omitted
 * but not `null`, and an empty one (only spaces included) means "no label" (see `toCreateSeasonInput`).
 */
export class CreateSeasonDto implements CreateSeasonRequest {
  @ApiPropertyOptional({
    maxLength: SEASON_LIMITS.name.maxLength,
    example: 'Fake Season Cup',
    description: 'Optional label; the web shows "Season <year>" without one.',
  })
  @Trim()
  @IsOptionalButNotNull()
  @IsString()
  @MaxTextLength(SEASON_LIMITS.name.maxLength)
  readonly name?: string;

  @ApiProperty({ type: 'integer', minimum: SEASON_YEAR_LIMITS.min, maximum: SEASON_YEAR_LIMITS.max, example: 2026 })
  @IsInt()
  @Min(SEASON_YEAR_LIMITS.min)
  @Max(SEASON_YEAR_LIMITS.max)
  readonly year!: number;
}

/** The service input of a validated body. An omitted or empty `name` stays absent. */
export function toCreateSeasonInput(dto: CreateSeasonDto): CreateSeasonInput {
  return {
    ...(dto.name === undefined || dto.name === '' ? {} : { name: dto.name }),
    year: dto.year,
  };
}
