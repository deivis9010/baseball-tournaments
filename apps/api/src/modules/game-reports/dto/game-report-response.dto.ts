import {
  GAME_REPORT_STATUSES,
  GAME_STATUSES,
  GAME_RESULT_TYPES,
  ROSTER_ENTRY_STATUSES,
  type GameReportParticipant,
  type GameReportPlayer,
  type GameReportResponse,
  type GameReportRosterPlayer,
  type GameReportRosterResponse,
  type GameReportRosterSide,
  type GameReportStatus,
  type GameParticipantsResponse,
  type GameReportReviewResponse,
  type GameStatus,
  type SubmitGameReportResponse,
  type GameResult,
  type GameResultType,
  type RosterEntryStatus,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  GameParticipantsView,
  GameReportParticipantView,
  GameReportSubmissionView,
  GameReportView,
} from '../game-reports.types';
import { GameResultTiebreakDto } from './save-game-report-draft.dto';

/** OpenAPI description of `GameReportPlayer`: names only. */
export class GameReportPlayerDto implements GameReportPlayer {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a91' })
  readonly id!: string;

  @ApiProperty({ example: 'Fake' })
  readonly firstName!: string;

  @ApiProperty({ example: 'Player' })
  readonly lastName!: string;
}

/** OpenAPI description of `GameResult`. */
export class GameResultDto implements GameResult {
  @ApiProperty({ example: 5 })
  readonly homeRuns!: number;

  @ApiProperty({ example: 3 })
  readonly awayRuns!: number;

  @ApiProperty({ example: 7 })
  readonly inningsPlayed!: number;

  @ApiProperty({ enum: Object.values(GAME_RESULT_TYPES) })
  readonly type!: GameResultType;

  @ApiPropertyOptional({ type: GameResultTiebreakDto })
  readonly tiebreak?: GameResultTiebreakDto;

  @ApiPropertyOptional({ example: '665f1c2e8a1b2c3d4e5f6a7f' })
  readonly winnerEntryId?: string;
}

/** OpenAPI description of `GameReportParticipant`. */
export class GameReportParticipantDto implements GameReportParticipant {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f' })
  readonly teamEntryId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a90' })
  readonly rosterEntryId!: string;

  @ApiProperty({ example: 23, description: 'The team number of the roster entry.' })
  readonly number!: number;

  @ApiPropertyOptional({ example: '23/7' })
  readonly sheetNumber?: string;

  @ApiProperty({
    type: GameReportPlayerDto,
    nullable: true,
    description: 'Null for anyone but the board while the entry is linked by CURP and not approved.',
  })
  readonly player!: GameReportPlayerDto | null;
}

/** OpenAPI description of `GameReportResponse`. */
export class GameReportResponseDto implements GameReportResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6aa0' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a90' })
  readonly gameId!: string;

  @ApiPropertyOptional({ example: 1, description: 'Absent on the draft.' })
  readonly version?: number;

  @ApiProperty({ enum: Object.values(GAME_REPORT_STATUSES) })
  readonly status!: GameReportStatus;

  @ApiProperty({ type: GameResultDto })
  readonly result!: GameResultDto;

  @ApiProperty({ type: [GameReportParticipantDto] })
  readonly participants!: GameReportParticipantDto[];

  @ApiPropertyOptional({ description: "The board's comment when it returned the report." })
  readonly reviewComment?: string;

  @ApiPropertyOptional({ description: "The board's reason, on a version that corrects a published result." })
  readonly correctionReason?: string;

  @ApiProperty({ example: 1, description: 'The revision of the draft, for the next save to send back.' })
  readonly revision!: number;

  @ApiPropertyOptional({
    format: 'date-time',
    example: '2027-03-07T20:00:00.000Z',
    description: 'When the scorer submitted this version; absent on the draft.',
  })
  readonly submittedAt?: string;

  @ApiProperty({ format: 'date-time', example: '2027-03-07T19:30:00.000Z' })
  readonly updatedAt!: string;
}

/** OpenAPI description of `GameReportRosterPlayer`. */
export class GameReportRosterPlayerDto implements GameReportRosterPlayer {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a90' })
  readonly rosterEntryId!: string;

  @ApiProperty({ example: 23 })
  readonly number!: number;

  @ApiProperty({ enum: Object.values(ROSTER_ENTRY_STATUSES) })
  readonly status!: RosterEntryStatus;

  @ApiProperty({ type: GameReportPlayerDto, nullable: true })
  readonly player!: GameReportPlayerDto | null;
}

/** OpenAPI description of `GameReportRosterSide`. */
export class GameReportRosterSideDto implements GameReportRosterSide {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f' })
  readonly entryId!: string;

  @ApiProperty({ type: [GameReportRosterPlayerDto] })
  readonly players!: GameReportRosterPlayerDto[];
}

/** OpenAPI description of `GameReportRosterResponse`. */
export class GameReportRosterResponseDto implements GameReportRosterResponse {
  @ApiProperty({ type: GameReportRosterSideDto })
  readonly home!: GameReportRosterSideDto;

  @ApiProperty({ type: GameReportRosterSideDto })
  readonly away!: GameReportRosterSideDto;
}

/** One participant, field by field (never the stored `playerId` apart from the named player). */
function toParticipant(participant: GameReportParticipantView): GameReportParticipant {
  return {
    teamEntryId: participant.teamEntryId,
    rosterEntryId: participant.rosterEntryId,
    number: participant.number,
    ...(participant.sheetNumber === undefined ? {} : { sheetNumber: participant.sheetNumber }),
    player: participant.player,
  };
}

/**
 * Builds the response field by field, so a stored field (`leagueId`, `source`, `level`, `submittedBy`, the
 * participants' `playerId`) is never exposed by accident.
 */
export function toGameReportResponse(view: GameReportView): GameReportResponse {
  const { result } = view;
  return {
    id: view.id,
    gameId: view.gameId,
    ...(view.version === undefined ? {} : { version: view.version }),
    status: view.status,
    result: {
      homeRuns: result.homeRuns,
      awayRuns: result.awayRuns,
      inningsPlayed: result.inningsPlayed,
      type: result.type,
      ...(result.tiebreak === undefined
        ? {}
        : { tiebreak: { method: result.tiebreak.method, winnerEntryId: result.tiebreak.winnerEntryId } }),
      ...(result.winnerEntryId === undefined ? {} : { winnerEntryId: result.winnerEntryId }),
    },
    participants: view.participants.map(toParticipant),
    ...(view.reviewComment === undefined ? {} : { reviewComment: view.reviewComment }),
    ...(view.correctionReason === undefined ? {} : { correctionReason: view.correctionReason }),
    revision: view.revision,
    ...(view.submittedAt === undefined ? {} : { submittedAt: view.submittedAt.toISOString() }),
    updatedAt: view.updatedAt.toISOString(),
  };
}

/** OpenAPI description of the game part of `SubmitGameReportResponse`. */
export class SubmittedGameDto {
  @ApiProperty({ enum: Object.values(GAME_STATUSES), example: GAME_STATUSES.SUBMITTED })
  readonly status!: GameStatus;

  @ApiProperty({ example: 2, description: 'The new revision of the game.' })
  readonly revision!: number;
}

/** OpenAPI description of `SubmitGameReportResponse`. */
export class SubmitGameReportResponseDto implements SubmitGameReportResponse {
  @ApiProperty({ type: GameReportResponseDto })
  readonly report!: GameReportResponseDto;

  @ApiProperty({ type: SubmittedGameDto })
  readonly game!: SubmittedGameDto;
}

/** The submission answer, field by field. */
export function toSubmitGameReportResponse(view: GameReportSubmissionView): SubmitGameReportResponse {
  return {
    report: toGameReportResponse(view.report),
    game: { status: view.game.status, revision: view.game.revision },
  };
}

/** OpenAPI description of `GameReportReviewResponse`. */
export class GameReportReviewResponseDto implements GameReportReviewResponse {
  @ApiProperty({
    type: GameReportResponseDto,
    description: 'The version, now `returned` or `approved` (a correction: the new approved version).',
  })
  readonly report!: GameReportResponseDto;

  @ApiProperty({ type: SubmittedGameDto, description: 'The game, now `returned` or `published`.' })
  readonly game!: SubmittedGameDto;
}

/** The answer of a return, an approval or a correction, field by field. */
export function toGameReportReviewResponse(view: GameReportSubmissionView): GameReportReviewResponse {
  return toSubmitGameReportResponse(view);
}

/** OpenAPI description of `GameParticipantsResponse`. */
export class GameParticipantsResponseDto implements GameParticipantsResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a90' })
  readonly gameId!: string;

  @ApiProperty({ type: [GameReportParticipantDto] })
  readonly participants!: GameReportParticipantDto[];
}

/** The participants of a published game, field by field. */
export function toGameParticipantsResponse(view: GameParticipantsView): GameParticipantsResponse {
  return { gameId: view.gameId, participants: view.participants.map(toParticipant) };
}
