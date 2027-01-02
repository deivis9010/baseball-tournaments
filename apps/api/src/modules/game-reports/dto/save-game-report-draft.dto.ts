import {
  GAME_CAPTURE_RESULT_TYPES,
  GAME_REPORT_LIMITS,
  type GameParticipantInput,
  type GameResultInput,
  type GameResultTiebreak,
  type GameResultType,
  type SaveGameReportDraftRequest,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsObject,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { NO_DRAFT_REVISION, type SaveGameReportDraftInput } from '../game-reports.types';

/** `result.tiebreak`: a coin toss and the team entry that won it (one of the two sides, a rule of the service). */
export class GameResultTiebreakDto implements GameResultTiebreak {
  @ApiProperty({ enum: ['coinToss'] })
  @IsIn(['coinToss'])
  readonly method!: 'coinToss';

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f', description: 'The home or the away team entry.' })
  @IsMongoId()
  readonly winnerEntryId!: string;
}

/**
 * `result` of a draft: whole runs `GAME_REPORT_LIMITS.runs` (0–99) and innings (1–20), and only the
 * `regular` type for now (`GAME_CAPTURE_RESULT_TYPES`); anything else → 400 VALIDATION_FAILED. Whether a
 * tie has a valid tiebreak is a rule of the service (400 GAME_RESULT_TIED).
 */
export class GameResultInputDto implements GameResultInput {
  @ApiProperty({ minimum: GAME_REPORT_LIMITS.runs.min, maximum: GAME_REPORT_LIMITS.runs.max, example: 5 })
  @IsInt()
  @Min(GAME_REPORT_LIMITS.runs.min)
  @Max(GAME_REPORT_LIMITS.runs.max)
  readonly homeRuns!: number;

  @ApiProperty({ minimum: GAME_REPORT_LIMITS.runs.min, maximum: GAME_REPORT_LIMITS.runs.max, example: 3 })
  @IsInt()
  @Min(GAME_REPORT_LIMITS.runs.min)
  @Max(GAME_REPORT_LIMITS.runs.max)
  readonly awayRuns!: number;

  @ApiProperty({ minimum: GAME_REPORT_LIMITS.innings.min, maximum: GAME_REPORT_LIMITS.innings.max, example: 7 })
  @IsInt()
  @Min(GAME_REPORT_LIMITS.innings.min)
  @Max(GAME_REPORT_LIMITS.innings.max)
  readonly inningsPlayed!: number;

  @ApiProperty({ enum: GAME_CAPTURE_RESULT_TYPES })
  @IsIn(GAME_CAPTURE_RESULT_TYPES)
  readonly type!: GameResultType;

  @ApiPropertyOptional({ type: GameResultTiebreakDto, description: 'Only when the runs are equal.' })
  @IsOptionalButNotNull()
  @IsObject()
  @ValidateNested()
  @Type(() => GameResultTiebreakDto)
  readonly tiebreak?: GameResultTiebreakDto;
}

/** One participant: its side and roster entry, and optionally the number as written on the sheet. */
export class GameParticipantInputDto implements GameParticipantInput {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f', description: 'The home or the away team entry.' })
  @IsMongoId()
  readonly teamEntryId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a90', description: 'A roster entry of that team entry.' })
  @IsMongoId()
  readonly rosterEntryId!: string;

  @ApiPropertyOptional({
    maxLength: GAME_REPORT_LIMITS.sheetNumber.maxLength,
    example: '23/7',
    description: 'The number as written on the sheet; free text, only for the review.',
  })
  @IsOptionalButNotNull()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(GAME_REPORT_LIMITS.sheetNumber.maxLength)
  readonly sheetNumber?: string;
}

/**
 * Body of `PUT /api/organizations/:organizationId/tournaments/:tournamentId/games/:gameId/report`: the
 * whole draft. The DTO checks the shapes; the tie, the sides of the participants and the roster are rules
 * of the service. `participants` is capped at `GAME_REPORT_LIMITS.participants.maxItems` (abuse cap).
 */
export class SaveGameReportDraftDto implements SaveGameReportDraftRequest {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: NO_DRAFT_REVISION,
    description:
      'The `revision` of the draft as it was read; absent or 0 for the first save. Another one answers ' +
      '409 GAME_REPORT_REVISION_CONFLICT.',
  })
  @IsOptionalButNotNull()
  @IsInt()
  @Min(NO_DRAFT_REVISION)
  readonly revision?: number;

  @ApiProperty({ type: GameResultInputDto })
  @IsObject()
  @ValidateNested()
  @Type(() => GameResultInputDto)
  readonly result!: GameResultInputDto;

  @ApiProperty({ type: [GameParticipantInputDto], maxItems: GAME_REPORT_LIMITS.participants.maxItems })
  @IsArray()
  @ArrayMaxSize(GAME_REPORT_LIMITS.participants.maxItems)
  @ValidateNested({ each: true })
  @Type(() => GameParticipantInputDto)
  readonly participants!: GameParticipantInputDto[];
}

/**
 * The service input of a validated body: ids in lowercase (as stored), absent revision as `0`. It also maps
 * the `result` and `participants` of a correction (`CorrectGameReportDto`, which has no draft revision).
 */
export function toSaveGameReportDraftInput(
  dto: Pick<SaveGameReportDraftDto, 'revision' | 'result' | 'participants'>,
): SaveGameReportDraftInput {
  const { result } = dto;
  return {
    revision: dto.revision ?? NO_DRAFT_REVISION,
    result: {
      homeRuns: result.homeRuns,
      awayRuns: result.awayRuns,
      inningsPlayed: result.inningsPlayed,
      type: result.type,
      ...(result.tiebreak === undefined
        ? {}
        : { tiebreak: { method: result.tiebreak.method, winnerEntryId: result.tiebreak.winnerEntryId.toLowerCase() } }),
    },
    participants: dto.participants.map((participant) => ({
      teamEntryId: participant.teamEntryId.toLowerCase(),
      rosterEntryId: participant.rosterEntryId.toLowerCase(),
      ...(participant.sheetNumber === undefined ? {} : { sheetNumber: participant.sheetNumber }),
    })),
  };
}
