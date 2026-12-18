import { SEASON_LIMITS, type UpdateSeasonRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { assertAtLeastOneField } from '../../../common/validation/at-least-one-field';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { UpdateSeasonInput } from '../seasons.types';

/**
 * Body of `PATCH /api/organizations/:organizationId/seasons/:id`: only `name`. The year is fixed once
 * created and the status has its own endpoint, so `year` or `status` here → 400 (whitelist). `null` is
 * rejected; an empty (after trim) `name` removes the label. A body without `name` is rejected by
 * `toUpdateSeasonInput`.
 */
export class UpdateSeasonDto implements UpdateSeasonRequest {
  @ApiPropertyOptional({ maxLength: SEASON_LIMITS.name.maxLength, description: 'An empty name removes the label.' })
  @Trim()
  @IsOptionalButNotNull()
  @IsString()
  @MaxTextLength(SEASON_LIMITS.name.maxLength)
  readonly name?: string;
}

/** Every field a PATCH may change; `toUpdateSeasonInput` requires at least one of them. */
const UPDATABLE_FIELDS = ['name'] as const satisfies readonly (keyof UpdateSeasonDto)[];

/**
 * The service input of a validated body: an empty `name` as `null` ("remove the label"). A body with
 * no field → 400 VALIDATION_FAILED (`atLeastOneField`).
 */
export function toUpdateSeasonInput(dto: UpdateSeasonDto): UpdateSeasonInput {
  assertAtLeastOneField(dto, UPDATABLE_FIELDS);
  return dto.name === undefined ? {} : { name: dto.name === '' ? null : dto.name };
}
