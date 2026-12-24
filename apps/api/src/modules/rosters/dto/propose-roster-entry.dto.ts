import {
  CURP_INPUT_MAX_LENGTH,
  CURP_NOTICE_VERSION,
  type NewRosterPlayer,
  PLAYER_LIMITS,
  PLAYER_POSITIONS,
  type PlayerPosition,
  ROSTER_LIMITS,
  type RosterEntryFields,
} from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES, type ValidationErrorDetails } from '@baseball-tournaments/contracts/core';
import { HttpStatus } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsString,
  ValidateNested,
} from 'class-validator';
import { AppError } from '../../../common/errors/app-error';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { ProposeRosterEntryInput, RosterPlayerInput } from '../rosters.types';

/** Constraint reported on `playerId` and `newPlayer` when a body has both or neither. */
export const EXACTLY_ONE_OF = 'exactlyOneOf';

const POSITIONS = Object.values(PLAYER_POSITIONS);

/**
 * `newPlayer` of a proposal. Names as in the create player body. The CURP and the notice only have their
 * types checked here: the service normalizes the CURP and throws its own codes (`PLAYER_CURP_INVALID`,
 * `PLAYER_CURP_MINOR`, `PLAYER_NOTICE_NOT_ACCEPTED`). An empty CURP means "no CURP".
 */
export class NewRosterPlayerDto implements NewRosterPlayer {
  @ApiProperty({ minLength: PLAYER_LIMITS.firstName.minLength, maxLength: PLAYER_LIMITS.firstName.maxLength })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(PLAYER_LIMITS.firstName.maxLength)
  readonly firstName!: string;

  @ApiProperty({ minLength: PLAYER_LIMITS.lastName.minLength, maxLength: PLAYER_LIMITS.lastName.maxLength })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(PLAYER_LIMITS.lastName.maxLength)
  readonly lastName!: string;

  @ApiPropertyOptional({
    maxLength: CURP_INPUT_MAX_LENGTH,
    description: 'Optional. When the league already has it, the entry points to that player.',
  })
  @IsOptionalButNotNull()
  @MaxTextLength(CURP_INPUT_MAX_LENGTH)
  @IsString()
  readonly curp?: string;

  @ApiPropertyOptional({ example: CURP_NOTICE_VERSION, description: 'Required with a CURP.' })
  @IsOptionalButNotNull()
  @IsString()
  readonly noticeVersion?: string;

  @ApiPropertyOptional({ description: 'Must be `true` with a CURP.' })
  @IsOptionalButNotNull()
  @IsBoolean()
  readonly noticeAccepted?: boolean;
}

/**
 * Body of `POST .../team-entries/:teamEntryId/roster-entries`: exactly one of `playerId` and `newPlayer`
 * (checked in `toProposeRosterEntryInput`), the number and the positions. The number only has its type
 * checked here: a value outside 0–99 or with decimals answers the service's `ROSTER_NUMBER_INVALID`.
 */
export class ProposeRosterEntryDto implements RosterEntryFields {
  @ApiPropertyOptional({ example: '665f1c2e8a1b2c3d4e5f6a7b', description: 'A player of the league.' })
  @IsOptionalButNotNull()
  @IsMongoId()
  readonly playerId?: string;

  @ApiPropertyOptional({ type: NewRosterPlayerDto, description: 'A player who is not in the league yet.' })
  @IsOptionalButNotNull()
  @IsObject()
  @ValidateNested()
  @Type(() => NewRosterPlayerDto)
  readonly newPlayer?: NewRosterPlayerDto;

  @ApiProperty({ minimum: ROSTER_LIMITS.number.min, maximum: ROSTER_LIMITS.number.max, example: 23 })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  readonly number!: number;

  @ApiProperty({ enum: POSITIONS, isArray: true, maxItems: ROSTER_LIMITS.positions.maxItems })
  @IsArray()
  @ArrayMaxSize(ROSTER_LIMITS.positions.maxItems)
  @ArrayUnique()
  @IsIn(POSITIONS, { each: true })
  readonly positions!: PlayerPosition[];
}

/** The service input of a validated body; both or neither of `playerId` and `newPlayer` → 400 `exactlyOneOf`. */
export function toProposeRosterEntryInput(dto: ProposeRosterEntryDto): ProposeRosterEntryInput {
  return { player: playerOf(dto), number: dto.number, positions: dto.positions };
}

function playerOf(dto: ProposeRosterEntryDto): RosterPlayerInput {
  const { playerId, newPlayer } = dto;
  if (playerId !== undefined && newPlayer === undefined) return { kind: 'existing', playerId };
  if (newPlayer !== undefined && playerId === undefined) {
    const curp = newPlayer.curp?.trim() ?? '';
    return {
      kind: 'new',
      player: {
        firstName: newPlayer.firstName,
        lastName: newPlayer.lastName,
        ...(curp === ''
          ? {}
          : {
              curp: {
                value: curp,
                noticeVersion: newPlayer.noticeVersion ?? '',
                noticeAccepted: newPlayer.noticeAccepted ?? false,
              },
            }),
      },
    };
  }
  const details: ValidationErrorDetails = {
    fields: [
      { field: 'playerId', constraints: [EXACTLY_ONE_OF] },
      { field: 'newPlayer', constraints: [EXACTLY_ONE_OF] },
    ],
  };
  throw new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
}
