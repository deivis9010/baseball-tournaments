import type { UpdatePlayerRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';
import { assertAtLeastOneField } from '../../../common/validation/at-least-one-field';
import { FIRST_PLAYER_REVISION, type UpdatePlayerInput } from '../players.types';
import { CreatePlayerDto } from './create-player.dto';

/**
 * Body of `PATCH /api/organizations/:organizationId/players/:id`: the fields of `CreatePlayerDto`,
 * optional with the same validators, plus the required `revision` the change is based on. A missing
 * field keeps its value, an empty (after trim) `bats` or `throws` removes it, and `null` is rejected.
 * A body with only the revision is rejected by `toUpdatePlayerInput`.
 */
export class UpdatePlayerDto
  extends PartialType(CreatePlayerDto, { skipNullProperties: false })
  implements UpdatePlayerRequest
{
  @ApiProperty({
    type: 'integer',
    minimum: FIRST_PLAYER_REVISION,
    description: 'The `revision` of the player as it was read; an older one answers 409.',
  })
  @IsInt()
  @Min(FIRST_PLAYER_REVISION)
  readonly revision!: number;
}

/** Every field a PATCH may change; `toUpdatePlayerInput` requires at least one of them. */
const UPDATABLE_FIELDS = [
  'firstName',
  'lastName',
  'bats',
  'throws',
] as const satisfies readonly (keyof UpdatePlayerDto)[];

/**
 * The service input of a validated body: the revision and only the defined fields, an empty `bats` or
 * `throws` as `null` ("remove the field"). A body with no field → 400 VALIDATION_FAILED
 * (`atLeastOneField`).
 */
export function toUpdatePlayerInput(dto: UpdatePlayerDto): UpdatePlayerInput {
  assertAtLeastOneField(dto, UPDATABLE_FIELDS);
  return {
    revision: dto.revision,
    changes: {
      ...(dto.firstName === undefined ? {} : { firstName: dto.firstName }),
      ...(dto.lastName === undefined ? {} : { lastName: dto.lastName }),
      ...(dto.bats === undefined ? {} : { bats: dto.bats === '' ? null : dto.bats }),
      ...(dto.throws === undefined ? {} : { throws: dto.throws === '' ? null : dto.throws }),
    },
  };
}
