import type { UpdateUmpireRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { assertAtLeastOneField } from '../../../common/validation/at-least-one-field';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import type { UpdateUmpireInput } from '../umpires.types';
import { CreateUmpireDto } from './create-umpire.dto';

/**
 * Body of `PATCH /api/organizations/:organizationId/umpires/:id`: `name` of `CreateUmpireDto`, optional
 * with the same validators, plus `active` (`false` deactivates, `true` reactivates). A missing field
 * keeps its value; `null` is rejected. A body without any field is rejected by `toUpdateUmpireInput`.
 */
export class UpdateUmpireDto
  extends PartialType(CreateUmpireDto, { skipNullProperties: false })
  implements UpdateUmpireRequest
{
  @ApiPropertyOptional({ description: '`false` deactivates the umpire, `true` reactivates it.' })
  @IsOptionalButNotNull()
  @IsBoolean()
  readonly active?: boolean;
}

/** Every field a PATCH may change; `toUpdateUmpireInput` requires at least one of them. */
const UPDATABLE_FIELDS = ['name', 'active'] as const satisfies readonly (keyof UpdateUmpireDto)[];

/** The service input of a validated body: only the defined fields. No field → 400 (`atLeastOneField`). */
export function toUpdateUmpireInput(dto: UpdateUmpireDto): UpdateUmpireInput {
  assertAtLeastOneField(dto, UPDATABLE_FIELDS);
  return {
    ...(dto.name === undefined ? {} : { name: dto.name }),
    ...(dto.active === undefined ? {} : { active: dto.active }),
  };
}
