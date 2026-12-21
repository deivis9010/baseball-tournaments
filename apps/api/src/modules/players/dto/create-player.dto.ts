import {
  type CreatePlayerRequest,
  HANDEDNESS,
  type Handedness,
  PLAYER_LIMITS,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString } from 'class-validator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreatePlayerInput } from '../players.types';

/** What `bats` and `throws` accept: a side, or an empty text for "unknown". */
const HANDEDNESS_INPUTS = [...Object.values(HANDEDNESS), ''];

/**
 * Body of `POST /api/organizations/:organizationId/players`. Limits come from the contracts, so the
 * DTO, the schema and the web forms agree. Strings are trimmed before validation, so a name of only
 * spaces fails `isNotEmpty`. `bats` and `throws` may be omitted but not `null`; an empty one means
 * "unknown" (see `toCreatePlayerInput`).
 */
export class CreatePlayerDto implements CreatePlayerRequest {
  @ApiProperty({
    minLength: PLAYER_LIMITS.firstName.minLength,
    maxLength: PLAYER_LIMITS.firstName.maxLength,
    example: 'Jugador',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(PLAYER_LIMITS.firstName.maxLength)
  readonly firstName!: string;

  @ApiProperty({
    minLength: PLAYER_LIMITS.lastName.minLength,
    maxLength: PLAYER_LIMITS.lastName.maxLength,
    example: 'Prueba',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(PLAYER_LIMITS.lastName.maxLength)
  readonly lastName!: string;

  @ApiPropertyOptional({ enum: HANDEDNESS_INPUTS, description: 'Side the player bats from. Empty → unknown.' })
  @Trim()
  @IsOptionalButNotNull()
  @IsIn(HANDEDNESS_INPUTS)
  readonly bats?: Handedness | '';

  @ApiPropertyOptional({ enum: HANDEDNESS_INPUTS, description: 'Hand the player throws with. Empty → unknown.' })
  @Trim()
  @IsOptionalButNotNull()
  @IsIn(HANDEDNESS_INPUTS)
  readonly throws?: Handedness | '';
}

/** The service input of a validated body. An omitted or empty `bats` or `throws` stays absent. */
export function toCreatePlayerInput(dto: CreatePlayerDto): CreatePlayerInput {
  return {
    firstName: dto.firstName,
    lastName: dto.lastName,
    ...(dto.bats === undefined || dto.bats === '' ? {} : { bats: dto.bats }),
    ...(dto.throws === undefined || dto.throws === '' ? {} : { throws: dto.throws }),
  };
}
