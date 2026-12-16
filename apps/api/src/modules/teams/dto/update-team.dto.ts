import type { UpdateTeamRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { assertAtLeastOneField } from '../../../common/validation/at-least-one-field';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import type { UpdateTeamInput } from '../teams.types';
import { CreateTeamDto } from './create-team.dto';
import { toTeamColors } from './team-colors.dto';

/**
 * Body of `PATCH /api/organizations/:organizationId/teams/:id`: the fields of `CreateTeamDto`, all
 * optional with the same validators, plus `active` (`false` deactivates, `true` reactivates). A missing
 * field keeps its value; `null` is rejected for every field. `colors` replaces the whole object, so
 * colors without `secondary` remove the stored secondary color. A body without any field is rejected
 * by `toUpdateTeamInput`.
 */
export class UpdateTeamDto
  extends PartialType(CreateTeamDto, { skipNullProperties: false })
  implements UpdateTeamRequest
{
  @ApiPropertyOptional({ description: '`false` deactivates the team, `true` reactivates it.' })
  @IsOptionalButNotNull()
  @IsBoolean()
  readonly active?: boolean;
}

/** Every field a PATCH may change; `toUpdateTeamInput` requires at least one of them. */
const UPDATABLE_FIELDS = ['name', 'slug', 'colors', 'active'] as const satisfies readonly (keyof UpdateTeamDto)[];

/**
 * The service input of a validated body: only the defined fields, colors in lowercase. A body with no
 * field → 400 VALIDATION_FAILED (`atLeastOneField`).
 */
export function toUpdateTeamInput(dto: UpdateTeamDto): UpdateTeamInput {
  assertAtLeastOneField(dto, UPDATABLE_FIELDS);
  return {
    ...(dto.name === undefined ? {} : { name: dto.name }),
    ...(dto.slug === undefined ? {} : { slug: dto.slug }),
    ...(dto.colors === undefined ? {} : { colors: toTeamColors(dto.colors) }),
    ...(dto.active === undefined ? {} : { active: dto.active }),
  };
}
