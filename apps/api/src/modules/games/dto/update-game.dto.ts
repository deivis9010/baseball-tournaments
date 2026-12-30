import { GAME_LIMITS, type UpdateGameRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsInt, IsString, Min } from 'class-validator';
import { assertAtLeastOneField } from '../../../common/validation/at-least-one-field';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { FIRST_GAME_REVISION, type UpdateGameInput } from '../games.types';
import { CreateGameDto, lowerCaseIds, scorerOf } from './create-game.dto';
import { startOf } from './game-start';

/**
 * Body of `PATCH /api/organizations/:organizationId/tournaments/:tournamentId/games/:gameId`: the fields
 * of `CreateGameDto`, optional with the same validators, plus the required `revision` the change is
 * based on and an optional `reason`. A missing field keeps its value and `null` is rejected. A body with
 * only the revision (or the revision and a reason) is rejected by `toUpdateGameInput`, and so is one
 * with `startDate` without `startTime` or the other way round.
 *
 * Whether a reason is needed (any real change of the start, venue or teams) is a rule of the service:
 * a reason of only spaces counts as absent, so it answers 400 GAME_REASON_REQUIRED, not a length error.
 * `umpireIds` replaces the whole list (`[]` removes every umpire) and needs no reason; it inherits the
 * `UMPIRE_IDS_REQUEST_CAP` abuse cap of `CreateGameDto`. `scorerId` sets the scorer and `null` removes it;
 * no reason either.
 */
export class UpdateGameDto
  extends PartialType(CreateGameDto, { skipNullProperties: false })
  implements UpdateGameRequest
{
  @ApiProperty({
    type: 'integer',
    minimum: FIRST_GAME_REVISION,
    description: 'The `revision` of the game as it was read; another one answers 409 GAME_REVISION_CONFLICT.',
  })
  @IsInt()
  @Min(FIRST_GAME_REVISION)
  readonly revision!: number;

  @ApiPropertyOptional({
    maxLength: GAME_LIMITS.reason.maxLength,
    example: 'Fake reason: field maintenance',
    description:
      'Why the start, venue or teams change; required when one of them really changes (not for the umpires). Shown in the ' +
      "game's history to every member of the league; never written to the audit log.",
  })
  @IsOptionalButNotNull()
  @Trim()
  @IsString()
  @MaxTextLength(GAME_LIMITS.reason.maxLength)
  readonly reason?: string;
}

/** Every field a PATCH may change; `toUpdateGameInput` requires at least one of them. `reason` changes nothing. */
const UPDATABLE_FIELDS = [
  'startDate',
  'startTime',
  'venueId',
  'homeEntryId',
  'awayEntryId',
  'umpireIds',
  'scorerId',
] as const satisfies readonly (keyof UpdateGameDto)[];

/**
 * The service input of a validated body: the revision and only the defined fields, ids in lowercase (as
 * they are stored), the start as one league date and time, and an empty reason left out. A body with no
 * field → 400 VALIDATION_FAILED (`atLeastOneField`); `startDate` or `startTime` alone → 400
 * VALIDATION_FAILED (`isDefined` on the missing one).
 */
export function toUpdateGameInput(dto: UpdateGameDto): UpdateGameInput {
  assertAtLeastOneField(dto, UPDATABLE_FIELDS);
  const { reason } = dto;
  const start = startOf(dto);
  return {
    revision: dto.revision,
    ...(start === undefined ? {} : { start }),
    ...(dto.venueId === undefined ? {} : { venueId: dto.venueId.toLowerCase() }),
    ...(dto.homeEntryId === undefined ? {} : { homeEntryId: dto.homeEntryId.toLowerCase() }),
    ...(dto.awayEntryId === undefined ? {} : { awayEntryId: dto.awayEntryId.toLowerCase() }),
    ...(dto.umpireIds === undefined ? {} : { umpireIds: lowerCaseIds(dto.umpireIds) }),
    ...scorerOf(dto.scorerId),
    ...(reason === undefined || reason === '' ? {} : { reason }),
  };
}
