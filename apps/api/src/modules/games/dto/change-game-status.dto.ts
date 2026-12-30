import {
  type ChangeGameStatusRequest,
  GAME_LIMITS,
  GAME_STATUSES,
  type GameStatus,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { IsIn, IsInt, IsString, Min } from 'class-validator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { type ChangeGameStatusInput, FIRST_GAME_REVISION } from '../games.types';
import { CreateGameDto } from './create-game.dto';
import { fieldsError, START_TOGETHER_CONSTRAINT, startOf } from './game-start';

/** Constraint reported on a start or venue field sent with a target status other than `scheduled`. */
export const RESCHEDULE_ONLY_CONSTRAINT = 'rescheduleOnly';

/**
 * Body of `PATCH /api/organizations/:organizationId/tournaments/:tournamentId/games/:id/status`: the
 * `revision` the change is based on, the target `status`, the `reason` and, only to reschedule, the new
 * start and venue with the validators of `CreateGameDto`. `null` is rejected.
 *
 * `toChangeGameStatusInput` adds the rules between fields (400 VALIDATION_FAILED): a reschedule
 * (`status: scheduled`) needs `startDate` and `startTime`; any other target rejects them and `venueId`.
 * Whether the transition is allowed and whether the reason is there are rules of the service: a reason
 * of only spaces counts as absent, so it answers 400 GAME_REASON_REQUIRED, not a length error.
 */
export class ChangeGameStatusDto
  extends PartialType(PickType(CreateGameDto, ['startDate', 'startTime', 'venueId'] as const), {
    skipNullProperties: false,
  })
  // `reason` is optional here so a missing one answers 400 GAME_REASON_REQUIRED, not VALIDATION_FAILED.
  implements Omit<ChangeGameStatusRequest, 'reason'>
{
  @ApiProperty({
    type: 'integer',
    minimum: FIRST_GAME_REVISION,
    description: 'The `revision` of the game as it was read; another one answers 409 GAME_REVISION_CONFLICT.',
  })
  @IsInt()
  @Min(FIRST_GAME_REVISION)
  readonly revision!: number;

  @ApiProperty({
    enum: Object.values(GAME_STATUSES),
    description: '`postponed`, `scheduled` (reschedule a postponed game) or `cancelled` (final).',
  })
  @IsIn(Object.values(GAME_STATUSES))
  readonly status!: GameStatus;

  @ApiPropertyOptional({
    maxLength: GAME_LIMITS.reason.maxLength,
    example: 'Fake reason: rain',
    description:
      "Required for every status change. Shown in the game's history to every member of the league; " +
      'never written to the audit log.',
  })
  @IsOptionalButNotNull()
  @Trim()
  @IsString()
  @MaxTextLength(GAME_LIMITS.reason.maxLength)
  readonly reason?: string;
}

/**
 * The service input of a validated body: ids in lowercase, the start as one league date and time and
 * an empty reason left out. 400 VALIDATION_FAILED for `startDate` or `startTime` alone (`isDefined` on the
 * missing one), a reschedule without them (`isDefined` on both), or a start or venue sent to postpone or
 * cancel (`rescheduleOnly` on each).
 */
export function toChangeGameStatusInput(dto: ChangeGameStatusDto): ChangeGameStatusInput {
  const start = startOf(dto);
  const { status, venueId, reason } = dto;
  if (status === GAME_STATUSES.SCHEDULED) {
    if (start === undefined) throw fieldsError(['startDate', 'startTime'], START_TOGETHER_CONSTRAINT);
  } else {
    const sent = (['startDate', 'startTime', 'venueId'] as const).filter((field) => dto[field] !== undefined);
    if (sent.length > 0) throw fieldsError(sent, RESCHEDULE_ONLY_CONSTRAINT);
  }
  return {
    revision: dto.revision,
    status,
    ...(start === undefined ? {} : { start }),
    ...(venueId === undefined ? {} : { venueId: venueId.toLowerCase() }),
    ...(reason === undefined || reason === '' ? {} : { reason }),
  };
}
