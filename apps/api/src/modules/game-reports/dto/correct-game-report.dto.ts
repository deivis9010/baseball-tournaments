import { type CorrectGameReportRequest, GAME_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { IsInt, IsString, Min } from 'class-validator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { FIRST_GAME_REVISION } from '../../games/games.types';
import type { CorrectGameReportInput } from '../game-reports.types';
import { SaveGameReportDraftDto, toSaveGameReportDraftInput } from './save-game-report-draft.dto';

/**
 * Body of `POST …/games/:gameId/report/correction` (board): the game's revision as read, the whole
 * corrected report with the validators of a draft (`PickType` copies those of `result` and `participants`;
 * the draft's own `revision` is not part of it, so the whitelist rejects it), and the reason. `reason` is optional here so a
 * missing one, or one of only spaces (trimmed away), answers 400 GAME_REASON_REQUIRED from the service, as
 * a game's reason does, and not a length error.
 */
export class CorrectGameReportDto
  extends PickType(SaveGameReportDraftDto, ['result', 'participants'] as const)
  // `reason` is optional here so a missing one answers 400 GAME_REASON_REQUIRED, not VALIDATION_FAILED.
  implements Omit<CorrectGameReportRequest, 'reason'>
{
  @ApiProperty({
    type: 'integer',
    minimum: FIRST_GAME_REVISION,
    description: 'The `revision` of the game as it was read. Another one answers 409 GAME_REVISION_CONFLICT.',
  })
  @IsInt()
  @Min(FIRST_GAME_REVISION)
  readonly gameRevision!: number;

  @ApiPropertyOptional({
    maxLength: GAME_LIMITS.reason.maxLength,
    example: 'Fake reason: the sheet had another run in the 5th',
    description:
      'Required: why the published result changes. Stored on the new version, read by the board and the ' +
      "game's scorer; never written to the audit log or the game history.",
  })
  @IsOptionalButNotNull()
  @Trim()
  @IsString()
  @MaxTextLength(GAME_LIMITS.reason.maxLength)
  readonly reason?: string;
}

/** The service input of a validated correction: ids in lowercase, an empty reason left out. */
export function toCorrectGameReportInput(dto: CorrectGameReportDto): CorrectGameReportInput {
  const { result, participants } = toSaveGameReportDraftInput(dto);
  const { reason } = dto;
  return {
    gameRevision: dto.gameRevision,
    result,
    participants,
    ...(reason === undefined || reason === '' ? {} : { reason }),
  };
}
