import {
  type ApproveGameReportRequest,
  GAME_REPORT_LIMITS,
  type ReturnGameReportRequest,
} from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { ApproveGameReportInput, ReturnGameReportInput } from '../game-reports.types';
import { SubmitGameReportDto } from './submit-game-report.dto';

/**
 * Body of `POST …/games/:gameId/report/approval` (board): the revisions of the game and of the submitted
 * version as read, with the same validators as a submission.
 */
export class ApproveGameReportDto extends SubmitGameReportDto implements ApproveGameReportRequest {}

/**
 * Body of `POST …/games/:gameId/report/return` (board): the revisions as read and the comment for the
 * scorer. `comment` is optional here so a missing one, or one of only spaces (trimmed away), answers 400
 * GAME_REASON_REQUIRED from the service, as a game's reason does, and not a length error.
 */
export class ReturnGameReportDto
  extends SubmitGameReportDto
  // `comment` is optional here so a missing one answers 400 GAME_REASON_REQUIRED, not VALIDATION_FAILED.
  implements Omit<ReturnGameReportRequest, 'comment'>
{
  @ApiPropertyOptional({
    maxLength: GAME_REPORT_LIMITS.reviewComment.maxLength,
    example: 'Fake comment: the away team had 10 players on the sheet',
    description:
      'Required: what the scorer must fix. Only the board and the assigned scorer read it; never written to ' +
      'the audit log or the game history.',
  })
  @IsOptionalButNotNull()
  @Trim()
  @IsString()
  @MaxTextLength(GAME_REPORT_LIMITS.reviewComment.maxLength)
  readonly comment?: string;
}

/** The service input of a validated return: an empty comment left out. */
export function toReturnGameReportInput(dto: ReturnGameReportDto): ReturnGameReportInput {
  const { comment } = dto;
  return {
    gameRevision: dto.gameRevision,
    reportRevision: dto.reportRevision,
    ...(comment === undefined || comment === '' ? {} : { comment }),
  };
}

/** The service input of a validated approval. */
export function toApproveGameReportInput(dto: ApproveGameReportDto): ApproveGameReportInput {
  return { gameRevision: dto.gameRevision, reportRevision: dto.reportRevision };
}
