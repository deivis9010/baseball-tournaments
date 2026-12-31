import type { SubmitGameReportRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';
import { FIRST_GAME_REVISION } from '../../games/games.types';
import { FIRST_GAME_REPORT_REVISION, type SubmitGameReportInput } from '../game-reports.types';

/** Body of `POST …/games/:gameId/report/submission`: the revisions of the game and of the draft as read. */
export class SubmitGameReportDto implements SubmitGameReportRequest {
  @ApiProperty({
    type: 'integer',
    minimum: FIRST_GAME_REVISION,
    description: 'The `revision` of the game as it was read. Another one answers 409 GAME_REVISION_CONFLICT.',
  })
  @IsInt()
  @Min(FIRST_GAME_REVISION)
  readonly gameRevision!: number;

  @ApiProperty({
    type: 'integer',
    minimum: FIRST_GAME_REPORT_REVISION,
    description: 'The `revision` of the draft as it was read. Another one answers 409 GAME_REPORT_REVISION_CONFLICT.',
  })
  @IsInt()
  @Min(FIRST_GAME_REPORT_REVISION)
  readonly reportRevision!: number;
}

/** The service input of a validated body. */
export function toSubmitGameReportInput(dto: SubmitGameReportDto): SubmitGameReportInput {
  return { gameRevision: dto.gameRevision, reportRevision: dto.reportRevision };
}
